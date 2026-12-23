import type {
  PrDatasetChangedEvent,
  PrDatasetVersions,
  PrSyncDataset
} from "@/modules/prs/lib/pr-dataset-events-validation";

type Subscriber = (event: PrDatasetChangedEvent) => void;
type PrDatasetHub = {
  versions: PrDatasetVersions;
  subscribers: Set<Subscriber>;
  /** Closers of the open SSE responses, so a shutdown can end them. */
  streams: Set<() => void>;
};

const SHUTDOWN_SIGNALS = ["SIGTERM", "SIGINT"] as const;

/**
 * The sync cron runs from the instrumentation bundle and the SSE route from the app bundle:
 * each gets its own copy of this module, so the hub must live on globalThis to be shared.
 */
const globalKey = "__prFlowPrDatasetHub" as const;
type GlobalWithPrDatasetHub = typeof globalThis & { [globalKey]?: PrDatasetHub };

function hub(): PrDatasetHub {
  const scope = globalThis as GlobalWithPrDatasetHub;
  scope[globalKey] ??= {
    versions: { monitor: null, reviewerQueue: null },
    subscribers: new Set(),
    streams: new Set()
  };
  return scope[globalKey];
}

/**
 * The HTTP server waits for open responses before exiting, and an SSE response never ends by
 * itself: without this, one open PR page would hold a SIGTERM until the browser went away.
 */
function closeStreamsOnShutdown(signal: NodeJS.Signals): void {
  for (const close of [...hub().streams]) {
    try {
      close();
    } catch {
      // Keep closing the others.
    }
  }
  // Closing the last stream removed this listener. If nothing else handles the signal,
  // put back the default behavior we replaced by listening.
  if (process.listenerCount(signal) === 0) {
    process.kill(process.pid, signal);
  }
}

/**
 * Registers an open SSE response; `close` must end it. While at least one is open the process
 * listens for shutdown signals to close them. Returns the release, to call when the stream ends.
 */
export function trackPrDatasetStream(close: () => void): () => void {
  const { streams } = hub();
  if (streams.size === 0) {
    for (const signal of SHUTDOWN_SIGNALS) {
      process.on(signal, closeStreamsOnShutdown);
    }
  }
  streams.add(close);

  return () => {
    if (streams.delete(close) && streams.size === 0) {
      for (const signal of SHUTDOWN_SIGNALS) {
        process.off(signal, closeStreamsOnShutdown);
      }
    }
  };
}

/** Last change of each dataset seen by this process (`null`: none since it started). */
export function getPrDatasetVersions(): PrDatasetVersions {
  return { ...hub().versions };
}

export function subscribePrDatasetChanges(listener: Subscriber): () => void {
  const { subscribers } = hub();
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

/**
 * Tells open streams that what the API answers for `dataset` changed. Call it only for real
 * changes (never for a sync that just moved `synced_at`) and after the write is committed,
 * because clients refetch as soon as they hear it. Never throws.
 */
export function notifyPrDatasetChanged(dataset: PrSyncDataset, changedAt: Date = new Date()): void {
  const state = hub();
  const event: PrDatasetChangedEvent = { dataset, version: changedAt.toISOString() };
  state.versions[dataset] = event.version;

  for (const listener of [...state.subscribers]) {
    try {
      listener(event);
    } catch {
      // A bad subscriber must not break the sync that is reporting the change.
    }
  }
}

/** Clears versions and subscribers so test suites do not leak into each other. */
export function resetPrDatasetHubForTests(): void {
  const state = hub();
  state.versions = { monitor: null, reviewerQueue: null };
  state.subscribers.clear();
  for (const close of [...state.streams]) {
    close();
  }
}

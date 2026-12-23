import type {
  PrApiResponse,
  PrApiSuccess,
  ReviewerQueueApiResponse,
  ReviewerQueueApiSuccess
} from "@/modules/prs/lib/domain";
import {
  loadNotificationPreferences,
  NOTIFICATION_PREFERENCES_UPDATED_EVENT,
  resolveNotificationPollIntervalMs,
  shouldSyncPrsFromGithub
} from "@/modules/notifications/lib/notification-preferences";
import {
  PR_SYNC_DATASETS,
  prDatasetChangedEventSchema,
  prDatasetReadyEventSchema,
  type PrDatasetVersions,
  type PrSyncDataset
} from "@/modules/prs/lib/pr-dataset-events-validation";
import { loadPrMonitorLastSync, savePrMonitorLastSync } from "@/modules/prs/lib/pr-monitor-cache";
import {
  loadPrReviewerQueueLastSync,
  savePrReviewerQueueLastSync
} from "@/modules/prs/lib/pr-reviewer-queue-cache";
import {
  SyncDatasetStore,
  type SyncRequestKind,
  type SyncRequestResult
} from "@/modules/prs/lib/sync-dataset-store";

/**
 * How often a mounted PR page re-reads its dataset from the local API while visible and the
 * change stream is not connected (still connecting, dropped, or no EventSource at all).
 */
export const PR_PAGE_POLL_INTERVAL_MS = 5000;

/**
 * Data confirmed this recently (a server-seeded page, a request that just ended) is not read
 * again by a page mount or by the app-wide sync starting next to it.
 */
export const PR_DATA_JUST_CONFIRMED_MS = 5000;

/** Safety-net cadence while the change stream is connected and telling us when to refetch. */
export const PR_PAGE_STREAM_FALLBACK_POLL_INTERVAL_MS = 60_000;

/** SSE endpoint that says which dataset changed on the server (no payload). */
export const PR_DATASET_EVENTS_URL = "/api/prs/events";

const MONITOR_REQUESTS: Record<SyncRequestKind, { url: string; method: "GET" | "POST" }> = {
  get: { url: "/api/prs", method: "GET" },
  background: { url: "/api/prs?mode=background", method: "POST" },
  manual: { url: "/api/prs", method: "POST" }
};

async function requestJson<TResponse>(
  url: string,
  method: "GET" | "POST",
  etag: string | null
): Promise<SyncRequestResult<TResponse>> {
  const init: RequestInit = { method, cache: "no-store" };
  if (etag) {
    init.headers = { "If-None-Match": etag };
  }

  const result = await fetch(url, init);
  if (result.status === 304) {
    return { notModified: true };
  }

  const body = (await result.json()) as TResponse;
  return { ok: result.ok, body, etag: result.headers?.get("ETag") ?? null };
}

export const prMonitorStore = new SyncDatasetStore<PrApiResponse, PrApiSuccess>({
  request: (kind, etag) => {
    const { url, method } = MONITOR_REQUESTS[kind];
    return requestJson<PrApiResponse>(url, method, etag);
  },
  loadCached: loadPrMonitorLastSync,
  saveCached: savePrMonitorLastSync,
  loadFailureMessage: "Falha ao carregar monitor.",
  networkErrorMessage: "Erro de rede ao consultar monitor."
});

export const prReviewerQueueStore = new SyncDatasetStore<
  ReviewerQueueApiResponse,
  ReviewerQueueApiSuccess
>({
  request: (_kind, etag) =>
    requestJson<ReviewerQueueApiResponse>("/api/prs/reviewer-queue", "GET", etag),
  loadCached: loadPrReviewerQueueLastSync,
  saveCached: savePrReviewerQueueLastSync,
  loadFailureMessage: "Falha ao carregar fila de revisão.",
  networkErrorMessage: "Erro de rede ao consultar fila de revisão."
});

/** Manual sync of my PRs with GitHub. */
export function refreshPrMonitor(): Promise<PrApiResponse | null> {
  return prMonitorStore.run("manual", { failureMessage: "Falha ao sincronizar monitor." });
}

/** Manual sync from the reviewer queue page: sync with GitHub, then re-read the queue. */
export function refreshPrReviewerQueue(): Promise<ReviewerQueueApiResponse | null> {
  return prReviewerQueueStore.run("get", {
    failureMessage: "Falha ao sincronizar fila de revisão.",
    prepare: () => prMonitorStore.run("manual", { silent: true })
  });
}

// --- The single refresh loop --------------------------------------------------------------
// Two kinds of demand feed one timer: the app-wide background sync (cadence and GitHub sync
// decided by the notification preferences) and PR pages keeping their dataset fresh. Pages
// are told by the server when to refetch (one shared SSE stream), so their timer is only a
// slow safety net; without a live stream it falls back to the fast re-read. Each tick issues
// at most one request per endpoint.

export type { PrSyncDataset };

const pageStores = { monitor: prMonitorStore, reviewerQueue: prReviewerQueueStore } as const;
const pageWatchers: Record<PrSyncDataset, number> = { monitor: 0, reviewerQueue: 0 };
let backgroundUsers = 0;
let lastBackgroundAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let ticking = false;
let stream: EventSource | null = null;
/** True between a `ready` and the next stream error: the server is pushing changes to us. */
let streamLive = false;
let streamConnections = 0;

function hasPageWatchers(): boolean {
  return pageWatchers.monitor > 0 || pageWatchers.reviewerQueue > 0;
}

function backgroundIntervalMs(now: Date): number {
  return resolveNotificationPollIntervalMs(loadNotificationPreferences(), now);
}

function schedule(): void {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (ticking) {
    return; // The running tick schedules the next one when it finishes.
  }

  const delays: number[] = [];
  if (backgroundUsers > 0) {
    const now = new Date();
    delays.push(Math.max(0, lastBackgroundAt + backgroundIntervalMs(now) - now.getTime()));
  }
  if (hasPageWatchers()) {
    delays.push(streamLive ? PR_PAGE_STREAM_FALLBACK_POLL_INTERVAL_MS : PR_PAGE_POLL_INTERVAL_MS);
  }
  if (delays.length > 0) {
    timer = setTimeout(() => void tick(), Math.min(...delays));
  }
}

function parseStreamData(message: Event): unknown {
  try {
    return JSON.parse((message as MessageEvent<string>).data);
  } catch {
    return undefined;
  }
}

/** Conditional GET of every dataset a mounted page is watching. */
function revalidateWatchedDatasets(): void {
  for (const dataset of PR_SYNC_DATASETS) {
    if (pageWatchers[dataset] > 0) {
      void pageStores[dataset].revalidate();
    }
  }
}

/**
 * First connect: the page loaded its data just before the stream opened. Refetch only what
 * the server changed after the data we hold, once the initial request has settled.
 */
async function catchUpWithServer(source: EventSource, versions: PrDatasetVersions): Promise<void> {
  await Promise.all(
    PR_SYNC_DATASETS.map(async (dataset) => {
      const version = versions[dataset];
      if (version === null) {
        return;
      }
      const store = pageStores[dataset];
      await store.whenIdle();
      if (stream !== source || pageWatchers[dataset] === 0) {
        return;
      }
      const held = store.getSnapshot().response;
      if (held && "fetchedAt" in held && Date.parse(held.fetchedAt) < Date.parse(version)) {
        void store.revalidate();
      }
    })
  );
}

function openStream(): void {
  if (stream || typeof EventSource === "undefined") {
    return;
  }

  const source = new EventSource(PR_DATASET_EVENTS_URL);
  stream = source;
  streamConnections = 0;

  // The server sends `ready` on every (re)connect.
  source.addEventListener("ready", (message) => {
    if (stream !== source) {
      return;
    }
    streamConnections += 1;
    streamLive = true;
    schedule();

    if (streamConnections > 1) {
      // The stream dropped and came back: anything may have changed meanwhile.
      revalidateWatchedDatasets();
      return;
    }
    const parsed = prDatasetReadyEventSchema.safeParse(parseStreamData(message));
    if (parsed.success) {
      void catchUpWithServer(source, parsed.data.versions);
    }
  });

  source.addEventListener("dataset", (message) => {
    const parsed = prDatasetChangedEventSchema.safeParse(parseStreamData(message));
    if (stream !== source || !parsed.success || pageWatchers[parsed.data.dataset] === 0) {
      return;
    }
    // A hidden tab waits: becoming visible refetches everything it watches.
    if (document.visibilityState !== "hidden") {
      void pageStores[parsed.data.dataset].revalidate();
    }
  });

  source.addEventListener("error", () => {
    if (stream !== source) {
      return;
    }
    streamLive = false;
    if (source.readyState === 2) {
      // CLOSED: the browser gave up reconnecting. The next tick opens a new stream.
      source.close();
      stream = null;
    }
    schedule(); // Back to the fast re-read until the stream is live again.
  });
}

function closeStream(): void {
  stream?.close();
  stream = null;
  streamLive = false;
  streamConnections = 0;
}

function onVisibilityChange(): void {
  if (document.visibilityState === "visible") {
    revalidateWatchedDatasets();
  }
}

async function runBackgroundSync(): Promise<void> {
  const now = new Date();
  lastBackgroundAt = now.getTime();

  if (shouldSyncPrsFromGithub(loadNotificationPreferences(), now, document.visibilityState === "visible")) {
    // The queue is read after the GitHub sync so it reflects what the sync just wrote.
    await prMonitorStore.run("background", { silent: true });
    await prReviewerQueueStore.run("get", { silent: true });
    return;
  }

  await Promise.all([
    prMonitorStore.ensureFresh(PR_DATA_JUST_CONFIRMED_MS),
    prReviewerQueueStore.ensureFresh(PR_DATA_JUST_CONFIRMED_MS)
  ]);
}

async function tick(): Promise<void> {
  timer = undefined;
  ticking = true;

  try {
    const now = new Date();
    if (backgroundUsers > 0 && now.getTime() - lastBackgroundAt >= backgroundIntervalMs(now)) {
      await runBackgroundSync();
    } else if (document.visibilityState !== "hidden") {
      await Promise.all([
        pageWatchers.monitor > 0 ? prMonitorStore.run("get", { silent: true }) : null,
        pageWatchers.reviewerQueue > 0 ? prReviewerQueueStore.run("get", { silent: true }) : null
      ]);
    }
  } finally {
    ticking = false;
    if (hasPageWatchers()) {
      openStream(); // No-op unless a previous stream was closed for good.
    }
    schedule();
  }
}

/**
 * A mounted PR page keeps its dataset fresh: the first watcher opens the change stream shared
 * by every hook, the last one to leave closes it. Returns the release.
 */
export function watchPrDataset(dataset: PrSyncDataset): () => void {
  if (!hasPageWatchers()) {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  pageWatchers[dataset] += 1;
  openStream();
  schedule();

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    pageWatchers[dataset] -= 1;
    if (!hasPageWatchers()) {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      closeStream();
    }
    schedule();
  };
}

/**
 * App-wide sync driven by the notification preferences: syncs right away, then at the
 * configured cadence. Returns the release.
 */
export function startPrBackgroundSync(): () => void {
  backgroundUsers += 1;
  if (backgroundUsers === 1) {
    lastBackgroundAt = 0;
    window.addEventListener(NOTIFICATION_PREFERENCES_UPDATED_EVENT, schedule);
    schedule();
  }

  return () => {
    backgroundUsers -= 1;
    if (backgroundUsers === 0) {
      window.removeEventListener(NOTIFICATION_PREFERENCES_UPDATED_EVENT, schedule);
    }
    schedule();
  };
}

/** Test helper: forget in-memory data held by both stores. */
export function resetPrSyncStores(): void {
  prMonitorStore.reset();
  prReviewerQueueStore.reset();
}

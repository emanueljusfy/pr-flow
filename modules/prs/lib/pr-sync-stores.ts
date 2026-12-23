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

/** How often a mounted PR page re-reads its dataset from the local API while visible. */
export const PR_PAGE_POLL_INTERVAL_MS = 5000;

/**
 * Data confirmed this recently (a server-seeded page, a request that just ended) is not read
 * again by a page mount or by the app-wide sync starting next to it.
 */
export const PR_DATA_JUST_CONFIRMED_MS = 5000;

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

// --- The single polling loop --------------------------------------------------------------
// Two kinds of demand feed one timer: the app-wide background sync (cadence and GitHub sync
// decided by the notification preferences) and PR pages asking for a fast re-read of their
// dataset. Each tick issues at most one request per endpoint.

export type PrSyncDataset = "monitor" | "reviewerQueue";

const pageWatchers: Record<PrSyncDataset, number> = { monitor: 0, reviewerQueue: 0 };
let backgroundUsers = 0;
let lastBackgroundAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let ticking = false;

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
    delays.push(PR_PAGE_POLL_INTERVAL_MS);
  }
  if (delays.length > 0) {
    timer = setTimeout(() => void tick(), Math.min(...delays));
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
    schedule();
  }
}

/** A mounted PR page keeps its dataset fresh at the page cadence. Returns the release. */
export function watchPrDataset(dataset: PrSyncDataset): () => void {
  pageWatchers[dataset] += 1;
  schedule();

  return () => {
    pageWatchers[dataset] -= 1;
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

import { and, eq } from "drizzle-orm";
import { getGithubLogin } from "@/modules/app/lib/github-login-repository";
import type { MonitoredPr, PrReviewContextRecord, ReviewerQueuePr } from "@/modules/prs/lib/domain";
import {
  prMonitorCache,
  prReviewContextCache,
  prReviewerQueueCache,
  prSyncMeta,
  type PrSyncMetaRow
} from "@/modules/prs/lib/schema";
import { prReviewContextSchema } from "@/modules/prs/lib/pr-review-context-validation";
import { getDb } from "@/modules/db/lib/db";
import { notifyPrDatasetChanged } from "@/modules/prs/lib/pr-dataset-events";

const SINGLETON_ID = "default";

function toIso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

export async function getPrSyncMeta() {
  const db = getDb();
  const [row] = await db.select().from(prSyncMeta).where(eq(prSyncMeta.id, SINGLETON_ID));
  return row ?? null;
}

export async function hasPrCache(): Promise<boolean> {
  const meta = await getPrSyncMeta();
  return meta?.lastSyncedAt != null && meta.lastSyncStatus === "ok";
}

type PrDb = ReturnType<typeof getDb>;

type PrSyncMetaInput = {
  githubLogin: string | null;
  status: "ok" | "unauthenticated" | "error";
  error?: string | null;
};

type PrCacheTable = typeof prMonitorCache | typeof prReviewerQueueCache | typeof prReviewContextCache;

/**
 * Writes the sync meta and tells whether something the API answers changed (status, error
 * or login). `last_synced_at` moving alone does not count.
 */
function writePrSyncMeta(db: PrDb, input: PrSyncMetaInput, now: Date): boolean {
  const previous = db.select().from(prSyncMeta).where(eq(prSyncMeta.id, SINGLETON_ID)).get();
  const values = {
    githubLogin: input.githubLogin,
    lastSyncedAt: now,
    lastSyncStatus: input.status,
    lastSyncError: input.error ?? null
  };

  db.insert(prSyncMeta)
    .values({ id: SINGLETON_ID, ...values })
    .onConflictDoUpdate({ target: prSyncMeta.id, set: values })
    .run();

  return (
    previous?.lastSyncStatus !== values.lastSyncStatus ||
    (previous.lastSyncError ?? null) !== values.lastSyncError ||
    (previous.githubLogin ?? null) !== values.githubLogin
  );
}

/**
 * Writes one singleton cache row. When the serialized data equals what is
 * stored, only `synced_at` moves: the JSON blob (about 1 MB for the review
 * context) is compared inside SQLite and never rewritten. Returns whether the data changed.
 */
function writePrCacheRow(db: PrDb, table: PrCacheTable, data: unknown[], now: Date): boolean {
  // The three tables share one shape; the cast only erases the `data` item type.
  const cache = table as typeof prMonitorCache;
  const payload = data as MonitoredPr[];

  const touched = db
    .update(cache)
    .set({ syncedAt: now })
    .where(and(eq(cache.id, SINGLETON_ID), eq(cache.data, payload)))
    .run();
  if (touched.changes > 0) {
    return false;
  }

  db.insert(cache)
    .values({ id: SINGLETON_ID, data: payload, syncedAt: now })
    .onConflictDoUpdate({ target: cache.id, set: { data: payload, syncedAt: now } })
    .run();
  return true;
}

/** A failed sync turns the API answers into stale/error (and back): both datasets change. */
function notifyPrSyncMetaChanged(changedAt: Date): void {
  notifyPrDatasetChanged("monitor", changedAt);
  notifyPrDatasetChanged("reviewerQueue", changedAt);
}

export async function savePrSyncMeta(input: PrSyncMetaInput): Promise<void> {
  const now = new Date();
  if (writePrSyncMeta(getDb(), input, now)) {
    notifyPrSyncMetaChanged(now);
  }
}

/**
 * Saves the three caches and the sync meta in one transaction: readers never
 * see a new monitor next to an old queue, and a failure leaves all four rows
 * as they were. `synced_at` always advances, so it keeps meaning "when GitHub
 * last confirmed this data" even when the data itself did not change. Open
 * `/api/prs/events` streams hear about it only after the commit, and only for
 * the datasets whose data (or the sync status) really changed.
 */
export async function savePrCaches(input: {
  monitor: MonitoredPr[];
  reviewerQueue: ReviewerQueuePr[];
  reviewContext: PrReviewContextRecord[];
  githubLogin: string;
}): Promise<void> {
  const now = new Date();

  const changed = getDb().transaction(
    (tx) => {
      const db = tx as unknown as PrDb;
      const monitor = writePrCacheRow(db, prMonitorCache, input.monitor, now);
      const reviewerQueue = writePrCacheRow(db, prReviewerQueueCache, input.reviewerQueue, now);
      writePrCacheRow(db, prReviewContextCache, input.reviewContext, now);
      const meta = writePrSyncMeta(db, { githubLogin: input.githubLogin, status: "ok", error: null }, now);
      return { monitor, reviewerQueue, meta };
    },
    { behavior: "immediate" }
  );

  if (changed.meta) {
    notifyPrSyncMetaChanged(now);
    return;
  }
  if (changed.monitor) {
    notifyPrDatasetChanged("monitor", now);
  }
  if (changed.reviewerQueue) {
    notifyPrDatasetChanged("reviewerQueue", now);
  }
}

async function resolvePrGithubLogin(metaGithubLogin: string | null | undefined): Promise<string | null> {
  if (metaGithubLogin?.trim()) {
    return metaGithubLogin.trim();
  }

  return getGithubLogin();
}

export async function loadPrMonitorCache(knownMeta?: PrSyncMetaRow | null): Promise<{
  data: MonitoredPr[];
  fetchedAt: string;
  githubLogin: string;
} | null> {
  const meta = knownMeta === undefined ? await getPrSyncMeta() : knownMeta;
  if (!meta?.lastSyncedAt || meta.lastSyncStatus !== "ok") {
    return null;
  }

  const db = getDb();
  const [row] = await db.select().from(prMonitorCache).where(eq(prMonitorCache.id, SINGLETON_ID));
  if (!row || !meta.githubLogin) {
    return null;
  }

  return {
    data: row.data,
    fetchedAt: toIso(row.syncedAt) ?? meta.lastSyncedAt.toISOString(),
    githubLogin: meta.githubLogin
  };
}

export async function loadPrMonitorCacheAllowStale(): Promise<{
  data: MonitoredPr[];
  fetchedAt: string;
  githubLogin: string;
} | null> {
  const db = getDb();
  const [row] = await db.select().from(prMonitorCache).where(eq(prMonitorCache.id, SINGLETON_ID));
  if (!row) {
    return null;
  }

  const meta = await getPrSyncMeta();
  const githubLogin = await resolvePrGithubLogin(meta?.githubLogin);
  if (!githubLogin) {
    return null;
  }

  return {
    data: row.data,
    fetchedAt: toIso(row.syncedAt) ?? new Date().toISOString(),
    githubLogin
  };
}

export async function loadPrReviewerQueueCache(knownMeta?: PrSyncMetaRow | null): Promise<{
  data: ReviewerQueuePr[];
  fetchedAt: string;
  githubLogin: string;
} | null> {
  const meta = knownMeta === undefined ? await getPrSyncMeta() : knownMeta;
  if (!meta?.lastSyncedAt || meta.lastSyncStatus !== "ok") {
    return null;
  }

  const db = getDb();
  const [row] = await db
    .select()
    .from(prReviewerQueueCache)
    .where(eq(prReviewerQueueCache.id, SINGLETON_ID));
  if (!row || !meta.githubLogin) {
    return null;
  }

  return {
    data: row.data,
    fetchedAt: toIso(row.syncedAt) ?? meta.lastSyncedAt.toISOString(),
    githubLogin: meta.githubLogin
  };
}

export async function loadPrReviewerQueueCacheAllowStale(): Promise<{
  data: ReviewerQueuePr[];
  fetchedAt: string;
  githubLogin: string;
} | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(prReviewerQueueCache)
    .where(eq(prReviewerQueueCache.id, SINGLETON_ID));
  if (!row) {
    return null;
  }

  const meta = await getPrSyncMeta();
  const githubLogin = await resolvePrGithubLogin(meta?.githubLogin);
  if (!githubLogin) {
    return null;
  }

  return {
    data: row.data,
    fetchedAt: toIso(row.syncedAt) ?? new Date().toISOString(),
    githubLogin
  };
}

export async function loadPrReviewContextCache(knownMeta?: PrSyncMetaRow | null): Promise<{
  data: PrReviewContextRecord[];
  fetchedAt: string;
  githubLogin: string;
} | null> {
  const meta = knownMeta === undefined ? await getPrSyncMeta() : knownMeta;
  if (!meta?.lastSyncedAt || meta.lastSyncStatus !== "ok") {
    return null;
  }

  const db = getDb();
  const [row] = await db
    .select()
    .from(prReviewContextCache)
    .where(eq(prReviewContextCache.id, SINGLETON_ID));
  if (!row || !meta.githubLogin) {
    return null;
  }

  // Stored JSON is untrusted: a row with another shape counts as no snapshot.
  const parsed = prReviewContextSchema.safeParse(row.data);
  if (!parsed.success) {
    return null;
  }

  return {
    data: parsed.data,
    fetchedAt: toIso(row.syncedAt) ?? meta.lastSyncedAt.toISOString(),
    githubLogin: meta.githubLogin
  };
}

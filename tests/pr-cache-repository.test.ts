import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/modules/db/lib/db";
import type { MonitoredPr, MonitoredPrRaw, PrReviewContextRecord, ReviewerQueuePr } from "@/modules/prs/lib/domain";
import {
  getPrSyncMeta,
  loadPrMonitorCache,
  loadPrReviewContextCache,
  loadPrReviewerQueueCache,
  savePrCaches
} from "@/modules/prs/lib/pr-cache-repository";
import { buildPrReviewContext } from "@/modules/prs/lib/pr-review-context";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";

const CACHE_TABLES = ["pr_monitor_cache", "pr_reviewer_queue_cache", "pr_review_context_cache"] as const;

function reviewContextRecord(title: string): PrReviewContextRecord {
  return {
    id: "PR_1",
    number: 1,
    title,
    url: "https://github.com/acme/a/pull/1",
    repository: "acme/a",
    authorLogin: "rigon",
    reviews: [{ login: "ana", state: "APPROVED", submittedAt: "2026-06-01T09:00:00Z" }]
  };
}

function rawPr(overrides: Partial<MonitoredPrRaw> = {}): MonitoredPrRaw {
  return {
    id: "PR_1",
    number: 1,
    title: "feat",
    url: "https://github.com/acme/a/pull/1",
    repository: "acme/a",
    createdAt: "2026-06-01T08:00:00Z",
    authorLogin: "rigon",
    requestedReviewers: [],
    reviews: [],
    ...overrides
  };
}

// The repository only serializes monitor and queue; those do not need full domain objects.
function snapshot(label: string) {
  return {
    monitor: [{ url: `https://github.com/acme/a/pull/1`, title: label }] as unknown as MonitoredPr[],
    reviewerQueue: [{ url: `https://github.com/acme/a/pull/2`, title: label }] as unknown as ReviewerQueuePr[],
    reviewContext: [reviewContextRecord(label)],
    githubLogin: "rigon"
  };
}

/** Counts statements that assign the `data` column, whatever the value. */
function trackDataWrites(): void {
  const db = getDb();
  db.run(sql.raw("CREATE TABLE data_writes (table_name text NOT NULL)"));
  for (const table of CACHE_TABLES) {
    db.run(
      sql.raw(
        `CREATE TRIGGER track_${table} AFTER UPDATE OF data ON ${table} BEGIN INSERT INTO data_writes VALUES ('${table}'); END`
      )
    );
  }
}

function dataWrites(): string[] {
  const rows = getDb().all<{ table_name: string }>(sql.raw("SELECT table_name FROM data_writes ORDER BY table_name"));
  return rows.map((row) => row.table_name);
}

async function loadAll() {
  return {
    monitor: await loadPrMonitorCache(),
    reviewerQueue: await loadPrReviewerQueueCache(),
    reviewContext: await loadPrReviewContextCache(),
    meta: await getPrSyncMeta()
  };
}

describe("savePrCaches", () => {
  it("stores the three caches and the sync meta with the same timestamp", async () => {
    await withAiReviewTestDb(async () => {
      const input = snapshot("first");
      await savePrCaches(input);

      const stored = await loadAll();
      expect(stored.monitor?.data).toEqual(input.monitor);
      expect(stored.reviewerQueue?.data).toEqual(input.reviewerQueue);
      expect(stored.reviewContext?.data).toEqual(input.reviewContext);
      expect(stored.meta?.lastSyncStatus).toBe("ok");
      expect(stored.meta?.githubLogin).toBe("rigon");

      const syncedAt = stored.meta?.lastSyncedAt?.toISOString();
      expect(stored.monitor?.fetchedAt).toBe(syncedAt);
      expect(stored.reviewerQueue?.fetchedAt).toBe(syncedAt);
      expect(stored.reviewContext?.fetchedAt).toBe(syncedAt);
    });
  });

  it("does not rewrite the data of a cache whose serialized content is identical", async () => {
    await withAiReviewTestDb(async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
      await savePrCaches(snapshot("same"));
      trackDataWrites();

      vi.setSystemTime(new Date("2026-06-01T10:10:00Z"));
      await savePrCaches(snapshot("same"));

      expect(dataWrites()).toEqual([]);

      // The sync still counts: meta and every `fetchedAt` move to the new sync time.
      const stored = await loadAll();
      expect(stored.meta?.lastSyncedAt?.toISOString()).toBe("2026-06-01T10:10:00.000Z");
      expect(stored.monitor?.fetchedAt).toBe("2026-06-01T10:10:00.000Z");
      expect(stored.reviewerQueue?.fetchedAt).toBe("2026-06-01T10:10:00.000Z");
      expect(stored.reviewContext?.fetchedAt).toBe("2026-06-01T10:10:00.000Z");
      expect(stored.reviewContext?.data).toEqual(snapshot("same").reviewContext);
    });
  });

  it("rewrites only the cache whose data changed", async () => {
    await withAiReviewTestDb(async () => {
      await savePrCaches(snapshot("before"));
      trackDataWrites();

      const next = { ...snapshot("before"), monitor: snapshot("after").monitor };
      await savePrCaches(next);

      expect(dataWrites()).toEqual(["pr_monitor_cache"]);
      const stored = await loadAll();
      expect(stored.monitor?.data).toEqual(next.monitor);
      expect(stored.reviewContext?.data).toEqual(next.reviewContext);
    });
  });

  it("leaves every cache and the meta untouched when a write fails midway", async () => {
    await withAiReviewTestDb(async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
      await savePrCaches(snapshot("before"));
      const before = await loadAll();

      // Monitor and reviewer queue are written first; the review context then aborts.
      getDb().run(
        sql.raw(
          "CREATE TRIGGER fail_review_context BEFORE UPDATE ON pr_review_context_cache BEGIN SELECT RAISE(ABORT, 'disk full'); END"
        )
      );

      vi.setSystemTime(new Date("2026-06-01T10:10:00Z"));
      await expect(savePrCaches(snapshot("after"))).rejects.toThrow(/disk full/);

      expect(await loadAll()).toEqual(before);

      // The connection is usable again: no transaction was left open.
      getDb().run(sql.raw("DROP TRIGGER fail_review_context"));
      await savePrCaches(snapshot("after"));
      expect((await loadAll()).monitor?.data).toEqual(snapshot("after").monitor);
    });
  });

  it("skips the review context rewrite when a later sync collects the same PRs", async () => {
    await withAiReviewTestDb(async () => {
      const reviews = [
        { login: "ana", state: "COMMENTED", submittedAt: "2026-06-01T09:00:00Z", body: "first wording" },
        { login: "bruno", state: "APPROVED", submittedAt: "2026-06-01T09:30:00Z", body: "" }
      ];
      const first = [
        rawPr({ reviews }),
        rawPr({ id: "PR_2", number: 2, url: "https://github.com/acme/b/pull/2", repository: "acme/b" })
      ];
      // Same PRs: other repository order, other review order, an edited review text.
      const second = [first[1], rawPr({ reviews: [reviews[1], { ...reviews[0], body: "edited wording" }] })];

      await savePrCaches({ ...snapshot("same"), reviewContext: buildPrReviewContext(first) });
      trackDataWrites();
      await savePrCaches({ ...snapshot("same"), reviewContext: buildPrReviewContext(second) });

      expect(dataWrites()).toEqual([]);
      expect((await loadPrReviewContextCache())?.data).toEqual(buildPrReviewContext(first));
    });
  });

  it("rewrites the review context when a review is added", async () => {
    await withAiReviewTestDb(async () => {
      const review = { login: "ana", state: "APPROVED", submittedAt: "2026-06-01T09:00:00Z" };
      await savePrCaches({ ...snapshot("same"), reviewContext: buildPrReviewContext([rawPr()]) });
      trackDataWrites();
      await savePrCaches({ ...snapshot("same"), reviewContext: buildPrReviewContext([rawPr({ reviews: [review] })]) });

      expect(dataWrites()).toEqual(["pr_review_context_cache"]);
    });
  });
});

describe("loadPrReviewContextCache", () => {
  it("drops the review body of a row stored before it left the snapshot", async () => {
    await withAiReviewTestDb(async () => {
      const record = reviewContextRecord("legacy");
      const legacy = [{ ...record, reviews: [{ ...record.reviews[0], body: "long text" }] }];
      await savePrCaches({ ...snapshot("legacy"), reviewContext: legacy });

      expect((await loadPrReviewContextCache())?.data).toEqual([record]);
    });
  });

  it("returns null when the stored row does not have the snapshot shape", async () => {
    await withAiReviewTestDb(async () => {
      const broken = [{ url: "https://github.com/acme/a/pull/1" }] as unknown as PrReviewContextRecord[];
      await savePrCaches({ ...snapshot("broken"), reviewContext: broken });

      expect(await loadPrReviewContextCache()).toBeNull();
    });
  });
});

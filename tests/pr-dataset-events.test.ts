import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/prs/events/route";
import type { MonitoredPr, PrReviewContextRecord, ReviewerQueuePr } from "@/modules/prs/lib/domain";
import { loadPrMonitorCache, savePrCaches, savePrSyncMeta } from "@/modules/prs/lib/pr-cache-repository";
import {
  getPrDatasetVersions,
  notifyPrDatasetChanged,
  resetPrDatasetHubForTests,
  subscribePrDatasetChanges
} from "@/modules/prs/lib/pr-dataset-events";
import {
  prDatasetChangedEventSchema,
  prDatasetReadyEventSchema,
  type PrDatasetChangedEvent
} from "@/modules/prs/lib/pr-dataset-events-validation";
import { withAiReviewTestDb } from "./pr-ai-review-test-db";

// The repository only serializes these; the tests do not need full domain objects.
function snapshot(label: string) {
  return {
    monitor: [{ url: "https://github.com/acme/a/pull/1", title: label }] as unknown as MonitoredPr[],
    reviewerQueue: [{ url: "https://github.com/acme/a/pull/2", title: label }] as unknown as ReviewerQueuePr[],
    reviewContext: [{ url: "https://github.com/acme/a/pull/1", body: label }] as unknown as PrReviewContextRecord[],
    githubLogin: "rigon"
  };
}

function collectEvents(): PrDatasetChangedEvent[] {
  const events: PrDatasetChangedEvent[] = [];
  subscribePrDatasetChanges((event) => events.push(event));
  return events;
}

afterEach(() => {
  resetPrDatasetHubForTests();
});

describe("PR dataset hub", () => {
  it("delivers the dataset and a version to every subscriber and remembers the version", () => {
    const first = collectEvents();
    const second = collectEvents();

    notifyPrDatasetChanged("monitor", new Date("2026-06-01T10:00:00Z"));

    const event = { dataset: "monitor", version: "2026-06-01T10:00:00.000Z" };
    expect(first).toEqual([event]);
    expect(second).toEqual([event]);
    expect(getPrDatasetVersions()).toEqual({ monitor: "2026-06-01T10:00:00.000Z", reviewerQueue: null });
  });

  it("stops delivering after unsubscribe and survives a subscriber that throws", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePrDatasetChanges(listener);
    subscribePrDatasetChanges(() => {
      throw new Error("broken stream");
    });
    const healthy = collectEvents();

    expect(() => notifyPrDatasetChanged("reviewerQueue")).not.toThrow();
    unsubscribe();
    notifyPrDatasetChanged("reviewerQueue");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveLength(2);
  });
});

describe("PR dataset event schemas", () => {
  it("accepts the events the server sends", () => {
    expect(
      prDatasetChangedEventSchema.safeParse({ dataset: "reviewerQueue", version: "2026-06-01T10:00:00.000Z" })
        .success
    ).toBe(true);
    expect(
      prDatasetReadyEventSchema.safeParse({ versions: { monitor: null, reviewerQueue: "2026-06-01T10:00:00.000Z" } })
        .success
    ).toBe(true);
  });

  it("rejects unknown datasets and malformed versions", () => {
    expect(
      prDatasetChangedEventSchema.safeParse({ dataset: "reviewContext", version: "2026-06-01T10:00:00.000Z" })
        .success
    ).toBe(false);
    expect(prDatasetChangedEventSchema.safeParse({ dataset: "monitor", version: "yesterday" }).success).toBe(false);
    expect(prDatasetReadyEventSchema.safeParse({ versions: { monitor: null } }).success).toBe(false);
  });
});

describe("cache writes notify only real changes", () => {
  it("announces both datasets on the first sync, with the version the API will answer", async () => {
    await withAiReviewTestDb(async () => {
      const events = collectEvents();
      await savePrCaches(snapshot("first"));

      const fetchedAt = (await loadPrMonitorCache())?.fetchedAt;
      expect(events).toEqual([
        { dataset: "monitor", version: fetchedAt },
        { dataset: "reviewerQueue", version: fetchedAt }
      ]);
    });
  });

  it("stays quiet when a sync only moves synced_at", async () => {
    await withAiReviewTestDb(async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
      await savePrCaches(snapshot("same"));
      const events = collectEvents();

      vi.setSystemTime(new Date("2026-06-01T10:10:00Z"));
      await savePrCaches(snapshot("same"));

      expect((await loadPrMonitorCache())?.fetchedAt).toBe("2026-06-01T10:10:00.000Z");
      expect(events).toEqual([]);
      expect(getPrDatasetVersions().monitor).toBe("2026-06-01T10:00:00.000Z");
    });
  });

  it("announces only the dataset whose data changed", async () => {
    await withAiReviewTestDb(async () => {
      await savePrCaches(snapshot("before"));
      const events = collectEvents();

      await savePrCaches({ ...snapshot("before"), reviewerQueue: snapshot("after").reviewerQueue });
      expect(events.map((event) => event.dataset)).toEqual(["reviewerQueue"]);

      // The review context is not served by the watched endpoints.
      await savePrCaches({
        ...snapshot("before"),
        reviewerQueue: snapshot("after").reviewerQueue,
        reviewContext: snapshot("after").reviewContext
      });
      expect(events).toHaveLength(1);
    });
  });

  it("announces both datasets when the sync status changes, once per distinct failure", async () => {
    await withAiReviewTestDb(async () => {
      await savePrCaches(snapshot("ok"));
      const events = collectEvents();

      await savePrSyncMeta({ githubLogin: "rigon", status: "error", error: "rate limit" });
      expect(events.map((event) => event.dataset)).toEqual(["monitor", "reviewerQueue"]);

      await savePrSyncMeta({ githubLogin: "rigon", status: "error", error: "rate limit" });
      expect(events).toHaveLength(2);

      // Recovering with the same data still changes the answers (stale -> ok).
      await savePrCaches(snapshot("ok"));
      expect(events.map((event) => event.dataset)).toEqual(["monitor", "reviewerQueue", "monitor", "reviewerQueue"]);
    });
  });

  it("does not announce a write that was rolled back", async () => {
    await withAiReviewTestDb(async () => {
      await savePrCaches(snapshot("before"));
      const events = collectEvents();
      const { getDb } = await import("@/modules/db/lib/db");
      const { sql } = await import("drizzle-orm");
      getDb().run(
        sql.raw(
          "CREATE TRIGGER fail_review_context BEFORE UPDATE ON pr_review_context_cache BEGIN SELECT RAISE(ABORT, 'disk full'); END"
        )
      );

      await expect(savePrCaches(snapshot("after"))).rejects.toThrow(/disk full/);

      expect(events).toEqual([]);
    });
  });
});

describe("GET /api/prs/events", () => {
  async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
    const { value } = await reader.read();
    return new TextDecoder().decode(value);
  }

  it("sends ready with the known versions, then one small event per change, and unsubscribes on abort", async () => {
    notifyPrDatasetChanged("monitor", new Date("2026-06-01T10:00:00Z"));
    const abort = new AbortController();
    const response = GET(new Request("http://localhost/api/prs/events", { signal: abort.signal }));

    expect(response.headers.get("Content-Type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    expect(await readChunk(reader)).toBe(
      'event: ready\ndata: {"versions":{"monitor":"2026-06-01T10:00:00.000Z","reviewerQueue":null}}\n\n'
    );

    notifyPrDatasetChanged("reviewerQueue", new Date("2026-06-01T10:05:00Z"));
    expect(await readChunk(reader)).toBe(
      'event: dataset\ndata: {"dataset":"reviewerQueue","version":"2026-06-01T10:05:00.000Z"}\n\n'
    );

    abort.abort();
    expect((await reader.read()).done).toBe(true);

    // Nothing is listening anymore: a later change reaches no stream.
    const late = vi.fn();
    const unsubscribe = subscribePrDatasetChanges(late);
    notifyPrDatasetChanged("monitor");
    unsubscribe();
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("ends open streams on SIGTERM and listens for signals only while a stream is open", async () => {
    const kill = vi.spyOn(process, "kill").mockReturnValue(true);
    const before = process.listenerCount("SIGTERM");

    const first = GET(new Request("http://localhost/api/prs/events")).body!.getReader();
    const second = GET(new Request("http://localhost/api/prs/events")).body!.getReader();
    await first.read();
    await second.read();
    expect(process.listenerCount("SIGTERM")).toBe(before + 1);
    expect(process.listenerCount("SIGINT")).toBeGreaterThan(0);

    process.emit("SIGTERM", "SIGTERM");

    expect((await first.read()).done).toBe(true);
    expect((await second.read()).done).toBe(true);
    expect(process.listenerCount("SIGTERM")).toBe(before);
    // Nobody else handles the signal here, so the default behavior is restored by re-raising it.
    expect(kill).toHaveBeenCalledTimes(before === 0 ? 1 : 0);
    kill.mockRestore();
  });

  it("stops listening for signals when the client goes away", async () => {
    const before = process.listenerCount("SIGTERM");
    const abort = new AbortController();
    const reader = GET(new Request("http://localhost/api/prs/events", { signal: abort.signal })).body!.getReader();
    await reader.read();
    expect(process.listenerCount("SIGTERM")).toBe(before + 1);

    abort.abort();

    expect(process.listenerCount("SIGTERM")).toBe(before);
  });

  it("does not leave a heartbeat timer behind after the client goes away", async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const response = GET(new Request("http://localhost/api/prs/events", { signal: abort.signal }));
    const reader = response.body!.getReader();
    await reader.read();
    expect(vi.getTimerCount()).toBe(1);

    abort.abort();

    expect(vi.getTimerCount()).toBe(0);
  });
});

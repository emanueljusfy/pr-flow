import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrMonitorSync } from "@/modules/prs/hooks/use-pr-monitor-sync";
import { usePrReviewerQueueSync } from "@/modules/prs/hooks/use-pr-reviewer-queue-sync";
import type { PrApiSuccess, ReviewerQueueApiSuccess } from "@/modules/prs/lib/domain";
import {
  PR_DATASET_EVENTS_URL,
  PR_PAGE_POLL_INTERVAL_MS,
  PR_PAGE_STREAM_FALLBACK_POLL_INTERVAL_MS,
  prMonitorStore,
  resetPrSyncStores
} from "@/modules/prs/lib/pr-sync-stores";

const FETCHED_AT = "2026-08-03T12:00:00.000Z";
const LATER = "2026-08-03T12:05:00.000Z";

function monitorOk(overrides: Partial<PrApiSuccess> = {}): PrApiSuccess {
  return { status: "ok", fetchedAt: FETCHED_AT, githubLogin: "rigon", data: [], ...overrides };
}

function queueOk(): ReviewerQueueApiSuccess {
  return { status: "ok", fetchedAt: FETCHED_AT, githubLogin: "rigon", data: [] };
}

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  private listeners = new Map<string, Set<(event: { data?: string }) => void>>();
  readyState = 0;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: { data?: string }) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  close() {
    this.readyState = 2;
  }

  get closed() {
    return this.readyState === 2;
  }

  emit(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(data === undefined ? {} : { data: JSON.stringify(data) });
    }
  }

  ready(versions: { monitor: string | null; reviewerQueue: string | null } = { monitor: null, reviewerQueue: null }) {
    this.readyState = 1;
    this.emit("ready", { versions });
  }

  static get open(): FakeEventSource[] {
    return FakeEventSource.instances.filter((source) => !source.closed);
  }
}

type Reply = { status?: number; body?: unknown; etag?: string };

function stubApi(replies: Record<string, () => Reply | Promise<Reply>>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = (await replies[`${init?.method ?? "GET"} ${String(input)}`]?.()) ?? { status: 500, body: {} };
    const status = reply.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(reply.etag ? { ETag: reply.etag } : {}),
      json: async () => structuredClone(reply.body)
    } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);

  const callsTo = (route: string) =>
    fetchMock.mock.calls.filter(([input, init]) => `${init?.method ?? "GET"} ${String(input)}` === route);
  return { fetchMock, callsTo };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setVisibility(state: "visible" | "hidden") {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

/** Mounts the monitor hook, waits for the first load and brings the stream up. */
async function mountMonitor(api: ReturnType<typeof stubApi>) {
  const view = renderHook(() => usePrMonitorSync());
  await waitFor(() => expect(view.result.current.response?.status).toBe("ok"));
  await waitFor(() => expect(view.result.current.isFetching).toBe(false));
  const source = FakeEventSource.open[0]!;
  await act(async () => source.ready());
  expect(api.callsTo("GET /api/prs").length).toBe(1);
  return { ...view, source };
}

beforeEach(() => {
  localStorage.clear();
  resetPrSyncStores();
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("one stream for the page", () => {
  it("opens a single stream for every hook and closes it when the last one unmounts", async () => {
    stubApi({
      "GET /api/prs": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queueOk() })
    });

    const monitorA = renderHook(() => usePrMonitorSync());
    const monitorB = renderHook(() => usePrMonitorSync());
    const queue = renderHook(() => usePrReviewerQueueSync());

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]?.url).toBe(PR_DATASET_EVENTS_URL);

    monitorA.unmount();
    queue.unmount();
    expect(FakeEventSource.open).toHaveLength(1);

    monitorB.unmount();
    expect(FakeEventSource.open).toHaveLength(0);
  });

  it("opens a new stream when a page mounts again", async () => {
    stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });

    renderHook(() => usePrMonitorSync()).unmount();
    renderHook(() => usePrMonitorSync());

    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.open).toHaveLength(1);
  });
});

describe("refetching on server events", () => {
  it("stays quiet while the stream is live and refetches conditionally on a dataset event", async () => {
    let body = monitorOk();
    const api = stubApi({ "GET /api/prs": () => ({ body, etag: `"${body.fetchedAt}"` }) });
    const { result, source } = await mountMonitor(api);

    await advance(PR_PAGE_POLL_INTERVAL_MS * 4);
    expect(api.callsTo("GET /api/prs").length).toBe(1);

    body = monitorOk({ fetchedAt: LATER, githubLogin: "changed" });
    await act(async () => source.emit("dataset", { dataset: "monitor", version: LATER }));
    await waitFor(() => expect(result.current.response).toMatchObject({ githubLogin: "changed" }));

    const calls = api.callsTo("GET /api/prs");
    expect(calls.length).toBe(2);
    expect(calls[1]?.[1]).toEqual({
      method: "GET",
      cache: "no-store",
      headers: { "If-None-Match": `"${FETCHED_AT}"` }
    });
  });

  it("ignores events for a dataset nobody watches and malformed events", async () => {
    const api = stubApi({
      "GET /api/prs": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queueOk() })
    });
    const { source } = await mountMonitor(api);

    await act(async () => {
      source.emit("dataset", { dataset: "reviewerQueue", version: LATER });
      source.emit("dataset", { dataset: "monitor" });
      source.emit("dataset");
    });
    await advance(100);

    expect(api.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("waits out a request already in flight instead of trusting what it read", async () => {
    let release: (reply: Reply) => void = () => {};
    let pending = false;
    const api = stubApi({
      "GET /api/prs": () => {
        if (!pending) {
          return { body: monitorOk({ fetchedAt: LATER, githubLogin: "fresh" }) };
        }
        pending = false;
        return new Promise<Reply>((resolve) => {
          release = resolve;
        });
      }
    });
    const { result, source } = await mountMonitor(api);
    expect(result.current.response).toMatchObject({ githubLogin: "fresh" });

    // A slow read that started before the change and still carries the old data.
    pending = true;
    void prMonitorStore.run("get", { silent: true });
    await act(async () => {
      source.emit("dataset", { dataset: "monitor", version: LATER });
      source.emit("dataset", { dataset: "monitor", version: LATER });
    });
    expect(api.callsTo("GET /api/prs").length).toBe(2);

    await act(async () => release({ body: monitorOk({ githubLogin: "old" }) }));
    await waitFor(() => expect(api.callsTo("GET /api/prs").length).toBe(3));
    await waitFor(() => expect(result.current.response).toMatchObject({ githubLogin: "fresh" }));
  });
});

describe("never stale after a dropped stream", () => {
  it("keeps a slow fallback poll while the stream is live", async () => {
    const api = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    await mountMonitor(api);

    await advance(PR_PAGE_STREAM_FALLBACK_POLL_INTERVAL_MS - 1000);
    expect(api.callsTo("GET /api/prs").length).toBe(1);

    await advance(1500);
    expect(api.callsTo("GET /api/prs").length).toBe(2);
  });

  it("goes back to the fast re-read while the stream is down and refetches on reconnect", async () => {
    const api = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    const { source } = await mountMonitor(api);

    await act(async () => {
      source.readyState = 0;
      source.emit("error");
    });
    await advance(PR_PAGE_POLL_INTERVAL_MS * 2 + 100);
    expect(api.callsTo("GET /api/prs").length).toBe(3);

    await act(async () => source.ready());
    await advance(100);
    expect(api.callsTo("GET /api/prs").length).toBe(4);

    await advance(PR_PAGE_POLL_INTERVAL_MS * 3);
    expect(api.callsTo("GET /api/prs").length).toBe(4);
  });

  it("replaces a stream the browser closed for good", async () => {
    const api = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    const { source } = await mountMonitor(api);

    await act(async () => {
      source.readyState = 2;
      source.emit("error");
    });
    expect(FakeEventSource.open).toHaveLength(0);

    await advance(PR_PAGE_POLL_INTERVAL_MS + 100);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.open).toHaveLength(1);
  });

  it("on first connect refetches only what changed after the data it holds", async () => {
    const api = stubApi({
      "GET /api/prs": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queueOk() })
    });
    const view = renderHook(() => ({ monitor: usePrMonitorSync(), queue: usePrReviewerQueueSync() }));
    await waitFor(() => expect(view.result.current.monitor.response?.status).toBe("ok"));
    await waitFor(() => expect(view.result.current.queue.response?.status).toBe("ok"));

    await act(async () => FakeEventSource.open[0]!.ready({ monitor: FETCHED_AT, reviewerQueue: LATER }));
    await advance(100);

    expect(api.callsTo("GET /api/prs").length).toBe(1);
    expect(api.callsTo("GET /api/prs/reviewer-queue").length).toBe(2);
  });

  it("refetches when the tab becomes visible and defers events received while hidden", async () => {
    const api = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    const { source } = await mountMonitor(api);

    await act(async () => {
      setVisibility("hidden");
      source.emit("dataset", { dataset: "monitor", version: LATER });
    });
    await advance(100);
    expect(api.callsTo("GET /api/prs").length).toBe(1);

    await act(async () => setVisibility("visible"));
    await advance(100);
    expect(api.callsTo("GET /api/prs").length).toBe(2);
  });

  it("stops listening and polling once the page unmounts", async () => {
    const api = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    const { source, unmount } = await mountMonitor(api);

    unmount();
    expect(source.closed).toBe(true);

    // Even if the closed stream still delivered something, nobody reacts.
    await act(async () => {
      source.emit("dataset", { dataset: "monitor", version: LATER });
      source.emit("ready", { versions: { monitor: LATER, reviewerQueue: LATER } });
      setVisibility("visible");
    });
    await advance(PR_PAGE_STREAM_FALLBACK_POLL_INTERVAL_MS * 2);

    expect(api.fetchMock).toHaveBeenCalledTimes(1);
  });
});

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingReviewCount } from "@/modules/notifications/hooks/use-pending-review-count";
import { usePrNotificationSync } from "@/modules/notifications/hooks/use-pr-notification-sync";
import { usePrMonitorSync } from "@/modules/prs/hooks/use-pr-monitor-sync";
import { usePrReviewerQueueSync } from "@/modules/prs/hooks/use-pr-reviewer-queue-sync";
import type { MonitoredPr, PrApiSuccess, ReviewerQueueApiSuccess, ReviewerQueuePr } from "@/modules/prs/lib/domain";
import { PR_MONITOR_SYNC_UPDATED_EVENT, savePrMonitorLastSync } from "@/modules/prs/lib/pr-monitor-cache";
import { savePrReviewerQueueLastSync } from "@/modules/prs/lib/pr-reviewer-queue-cache";
import { PR_PAGE_POLL_INTERVAL_MS, prMonitorStore, resetPrSyncStores } from "@/modules/prs/lib/pr-sync-stores";

const MONITOR_KEY = "pr-flow:last-sync";

const pr: MonitoredPr = {
  id: "PR_1",
  number: 1,
  title: "feat",
  url: "https://github.com/acme/a/pull/1",
  repository: "acme/a",
  createdAt: "2026-05-28T10:00:00Z",
  avaliou: [],
  naoAvaliou: ["ana"],
  semReviewersSolicitados: false,
  aprovou: [],
  solicitouAlteracoes: [],
  pendente: ["ana"],
  requestedReviewersCount: 1,
  statusGeral: "pending_review"
};

function monitorOk(overrides: Partial<PrApiSuccess> = {}): PrApiSuccess {
  return { status: "ok", fetchedAt: "2026-08-03T12:00:00Z", githubLogin: "rigon", data: [pr], ...overrides };
}

function queuePr(id: string): ReviewerQueuePr {
  return {
    id,
    number: 9,
    title: "review me",
    url: `https://github.com/acme/a/pull/${id}`,
    repository: "acme/a",
    myReviewStatus: "pending"
  } as ReviewerQueuePr;
}

function queueOk(data: ReviewerQueuePr[] = []): ReviewerQueueApiSuccess {
  return { status: "ok", fetchedAt: "2026-08-03T12:00:00Z", githubLogin: "rigon", data };
}

type Reply = { status?: number; body?: unknown; etag?: string };

/** Routes fetch by "METHOD url"; replies can be swapped between polls. */
function stubApi(replies: Record<string, () => Reply>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = replies[`${init?.method ?? "GET"} ${String(input)}`]?.() ?? { status: 500, body: {} };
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

beforeEach(() => {
  localStorage.clear();
  resetPrSyncStores();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("unchanged responses", () => {
  it("polling the same payload causes no render, no localStorage write and no sync event", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { callsTo } = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });

    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return usePrMonitorSync();
    });
    await waitFor(() => expect(result.current.response?.status).toBe("ok"));
    await waitFor(() => expect(result.current.isFetching).toBe(false));

    const firstResponse = result.current.response;
    const rendersAfterLoad = renders;
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const onSyncEvent = vi.fn();
    window.addEventListener(PR_MONITOR_SYNC_UPDATED_EVENT, onSyncEvent);

    await advance(PR_PAGE_POLL_INTERVAL_MS * 3);
    window.removeEventListener(PR_MONITOR_SYNC_UPDATED_EVENT, onSyncEvent);

    expect(callsTo("GET /api/prs").length).toBe(4);
    expect(renders).toBe(rendersAfterLoad);
    expect(result.current.response).toBe(firstResponse);
    expect(setItem).not.toHaveBeenCalled();
    expect(onSyncEvent).not.toHaveBeenCalled();
  });

  it("a network answer equal to the localStorage cache keeps the cached object", async () => {
    savePrMonitorLastSync(monitorOk());
    stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    const setItem = vi.spyOn(Storage.prototype, "setItem");

    const { result } = renderHook(() => usePrMonitorSync());
    const cached = result.current.response;
    expect(cached).toEqual(monitorOk());

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isFetching).toBe(false));

    expect(result.current.response).toBe(cached);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("picks up enrichment changes even when fetchedAt is the same", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let body = monitorOk();
    stubApi({ "GET /api/prs": () => ({ body }) });

    const { result } = renderHook(() => usePrMonitorSync());
    await waitFor(() => expect(result.current.response?.status).toBe("ok"));

    const slackShare = { sharedAt: "2026-08-03T12:01:00Z", channel: "squad" };
    body = monitorOk({ data: [{ ...pr, slackShare } as MonitoredPr] });
    await advance(PR_PAGE_POLL_INTERVAL_MS);

    expect(result.current.response).toMatchObject({ data: [{ slackShare }] });
    expect(JSON.parse(localStorage.getItem(MONITOR_KEY) ?? "{}")).toMatchObject({ data: [{ slackShare }] });
  });

  it("sends the last ETag and treats 304 as a no-op", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let notModified = false;
    const { callsTo } = stubApi({
      "GET /api/prs": () => (notModified ? { status: 304 } : { body: monitorOk(), etag: '"v1"' })
    });

    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return usePrMonitorSync();
    });
    await waitFor(() => expect(result.current.response?.status).toBe("ok"));
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    const rendersAfterLoad = renders;
    const firstResponse = result.current.response;

    notModified = true;
    await advance(PR_PAGE_POLL_INTERVAL_MS);

    const calls = callsTo("GET /api/prs");
    expect(calls[0]?.[1]).toEqual({ method: "GET", cache: "no-store" });
    expect(calls[1]?.[1]).toEqual({
      method: "GET",
      cache: "no-store",
      headers: { "If-None-Match": '"v1"' }
    });
    expect(renders).toBe(rendersAfterLoad);
    expect(result.current.response).toBe(firstResponse);
  });

  it("an external cache write (Slack share patch) reaches subscribers once", async () => {
    stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });
    const { result } = renderHook(() => usePrMonitorSync());
    await waitFor(() => expect(result.current.response?.status).toBe("ok"));

    const listener = vi.fn();
    const unsubscribe = prMonitorStore.subscribe(listener);
    act(() => {
      savePrMonitorLastSync(monitorOk({ githubLogin: "patched" }));
      savePrMonitorLastSync(monitorOk({ githubLogin: "patched" }));
    });
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(result.current.response).toMatchObject({ githubLogin: "patched" });
  });
});

describe("single poll loop", () => {
  it("shares one request between consumers that load at the same time", async () => {
    const { callsTo } = stubApi({
      "GET /api/prs": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queueOk([queuePr("Q1")]) })
    });

    const { result } = renderHook(() => ({
      monitorA: usePrMonitorSync(),
      monitorB: usePrMonitorSync(),
      queueA: usePrReviewerQueueSync(),
      queueB: usePrReviewerQueueSync(),
      pending: usePendingReviewCount()
    }));

    await waitFor(() => expect(result.current.pending).toBe(1));
    expect(result.current.monitorA.response).toBe(result.current.monitorB.response);
    expect(callsTo("GET /api/prs").length).toBe(1);
    expect(callsTo("GET /api/prs/reviewer-queue").length).toBe(1);
  });

  it("issues one request per endpoint per tick with pages and the notification sync mounted", async () => {
    // Sunday: outside business hours, so the background cadence is the 2 min GET fallback.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 7, 2, 10, 0, 0));
    const { fetchMock, callsTo } = stubApi({
      "GET /api/prs": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queueOk() })
    });

    renderHook(() => {
      usePrNotificationSync(() => {});
      usePendingReviewCount();
      return { monitor: usePrMonitorSync(), queue: usePrReviewerQueueSync() };
    });

    await advance(100);
    const monitorAtMount = callsTo("GET /api/prs").length;
    const queueAtMount = callsTo("GET /api/prs/reviewer-queue").length;
    expect(monitorAtMount).toBeLessThanOrEqual(2);
    expect(queueAtMount).toBeLessThanOrEqual(2);

    for (let tick = 1; tick <= 6; tick += 1) {
      await advance(PR_PAGE_POLL_INTERVAL_MS);
      expect(callsTo("GET /api/prs").length).toBe(monitorAtMount + tick);
      expect(callsTo("GET /api/prs/reviewer-queue").length).toBe(queueAtMount + tick);
    }
    expect(fetchMock.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
  });

  it("syncs with GitHub at the preference cadence during business hours, without page polling", async () => {
    // Wednesday 10:00 local: default preferences poll GitHub every 60 s.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 7, 5, 10, 0, 0));
    const { fetchMock, callsTo } = stubApi({
      "POST /api/prs?mode=background": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queueOk() })
    });

    const { unmount } = renderHook(() => usePrNotificationSync(() => {}));

    await advance(100);
    expect(callsTo("POST /api/prs?mode=background").length).toBe(1);
    expect(callsTo("GET /api/prs/reviewer-queue").length).toBe(1);

    await advance(59_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await advance(1_500);
    expect(callsTo("POST /api/prs?mode=background").length).toBe(2);
    expect(callsTo("GET /api/prs/reviewer-queue").length).toBe(2);

    unmount();
    await advance(180_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("stops polling a dataset when its page unmounts", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fetchMock } = stubApi({ "GET /api/prs": () => ({ body: monitorOk() }) });

    const { unmount } = renderHook(() => usePrMonitorSync());
    await advance(PR_PAGE_POLL_INTERVAL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    unmount();
    await advance(PR_PAGE_POLL_INTERVAL_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("alerts from the shared stores", () => {
  it("alerts once for a new PR in the reviewer queue and stays quiet on unchanged polls", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 7, 2, 10, 0, 0));
    savePrReviewerQueueLastSync(queueOk([queuePr("Q1")]));
    let queue = queueOk([queuePr("Q1")]);
    stubApi({
      "GET /api/prs": () => ({ body: monitorOk() }),
      "GET /api/prs/reviewer-queue": () => ({ body: queue })
    });

    const deliver = vi.fn();
    renderHook(() => {
      usePrNotificationSync(deliver);
      return usePrReviewerQueueSync();
    });

    await advance(PR_PAGE_POLL_INTERVAL_MS);
    expect(deliver).not.toHaveBeenCalled();

    queue = queueOk([queuePr("Q1"), queuePr("Q2")]);
    await advance(PR_PAGE_POLL_INTERVAL_MS);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0]?.[0]).toMatchObject({ type: "reviewerQueueNew" });

    await advance(PR_PAGE_POLL_INTERVAL_MS * 2);
    expect(deliver).toHaveBeenCalledTimes(1);
  });
});

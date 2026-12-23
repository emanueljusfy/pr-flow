import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrNotificationSync } from "@/modules/notifications/hooks/use-pr-notification-sync";
import { usePrMonitorSync } from "@/modules/prs/hooks/use-pr-monitor-sync";
import { usePrReviewerQueueSync } from "@/modules/prs/hooks/use-pr-reviewer-queue-sync";
import type { PrApiSuccess, ReviewerQueueApiSuccess } from "@/modules/prs/lib/domain";
import { savePrMonitorLastSync } from "@/modules/prs/lib/pr-monitor-cache";
import { resetPrSyncStores } from "@/modules/prs/lib/pr-sync-stores";

const MONITOR_GET = "GET /api/prs";
const MONITOR_BACKGROUND = "POST /api/prs?mode=background";
const MONITOR_MANUAL = "POST /api/prs";
const QUEUE_GET = "GET /api/prs/reviewer-queue";

// Local time: Sunday is outside business hours (no GitHub sync), Wednesday 10:00 is inside.
const SUNDAY = new Date(2026, 7, 2, 10, 0, 0);
const WEDNESDAY = new Date(2026, 7, 5, 10, 0, 0);

function monitorOk(fetchedAt = "2026-08-03T12:00:00Z"): PrApiSuccess {
  return { status: "ok", fetchedAt, githubLogin: "rigon", data: [] };
}

function queueOk(fetchedAt = "2026-08-03T12:00:00Z"): ReviewerQueueApiSuccess {
  return { status: "ok", fetchedAt, githubLogin: "rigon", data: [] };
}

/** Every route answers after `latencyMs`, like a real request would. */
function stubApi(latencyMs = 20) {
  const bodies: Record<string, unknown> = {
    [MONITOR_GET]: monitorOk(),
    [MONITOR_BACKGROUND]: monitorOk(),
    [MONITOR_MANUAL]: monitorOk(),
    [QUEUE_GET]: queueOk()
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => structuredClone(bodies[`${init?.method ?? "GET"} ${String(input)}`])
    } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);

  const callsTo = (route: string) =>
    fetchMock.mock.calls.filter(([input, init]) => `${init?.method ?? "GET"} ${String(input)}` === route)
      .length;

  return { fetchMock, callsTo };
}

/** Long enough for the mount requests to settle, shorter than any polling cadence. */
async function settleMount() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
}

beforeEach(() => {
  localStorage.clear();
  resetPrSyncStores();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("requests issued when a PR page mounts", () => {
  it("a page seeded by the server issues no request for its dataset", async () => {
    vi.setSystemTime(SUNDAY);
    const { fetchMock } = stubApi();

    const { result } = renderHook(() => ({
      monitor: usePrMonitorSync(monitorOk()),
      queue: usePrReviewerQueueSync(queueOk())
    }));
    await settleMount();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.monitor.response).toEqual(monitorOk());
    expect(result.current.monitor.loading).toBe(false);
  });

  it("the app-wide sync starting next to a seeded page does not re-read the seeded dataset", async () => {
    vi.setSystemTime(SUNDAY);
    const { callsTo } = stubApi();

    renderHook(() => {
      usePrNotificationSync(() => {});
      return usePrMonitorSync(monitorOk());
    });
    await settleMount();

    expect(callsTo(MONITOR_GET)).toBe(0);
    expect(callsTo(QUEUE_GET)).toBe(1);
  });

  it.each([
    ["mounted before", true],
    ["mounted after", false]
  ])("a page without a seed reads each dataset once with the app-wide sync %s it", async (_label, syncFirst) => {
    vi.setSystemTime(SUNDAY);
    // Slow enough and fast enough to cover both a request still in flight and one that just ended.
    for (const latencyMs of [0, 50]) {
      resetPrSyncStores();
      const { callsTo } = stubApi(latencyMs);

      const { unmount } = renderHook(() => {
        if (syncFirst) {
          usePrNotificationSync(() => {});
        }
        const pages = { monitor: usePrMonitorSync(), queue: usePrReviewerQueueSync() };
        if (!syncFirst) {
          usePrNotificationSync(() => {});
        }
        return pages;
      });
      await settleMount();

      expect(callsTo(MONITOR_GET)).toBe(1);
      expect(callsTo(QUEUE_GET)).toBe(1);
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it("during business hours a seeded page only gets the GitHub sync and the read that follows it", async () => {
    vi.setSystemTime(WEDNESDAY);
    const { callsTo } = stubApi();

    renderHook(() => {
      usePrNotificationSync(() => {});
      return { monitor: usePrMonitorSync(monitorOk()), queue: usePrReviewerQueueSync(queueOk()) };
    });
    await settleMount();

    expect(callsTo(MONITOR_GET)).toBe(0);
    expect(callsTo(MONITOR_BACKGROUND)).toBe(1);
    expect(callsTo(QUEUE_GET)).toBe(1);
  });

  it("a page without a seed fetches right away and shows the loading state", async () => {
    vi.setSystemTime(SUNDAY);
    const { callsTo } = stubApi();

    const { result } = renderHook(() => usePrMonitorSync());

    expect(callsTo(MONITOR_GET)).toBe(1);
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.response).toEqual(monitorOk()));
    expect(callsTo(MONITOR_GET)).toBe(1);
  });

  it("a seed older than what the store holds is revalidated once", async () => {
    vi.setSystemTime(SUNDAY);
    const newer = monitorOk("2026-08-03T13:00:00Z");
    savePrMonitorLastSync(newer);
    const { callsTo } = stubApi();

    const { result } = renderHook(() => {
      usePrNotificationSync(() => {});
      return usePrMonitorSync(monitorOk("2026-08-03T12:00:00Z"));
    });
    expect(result.current.response).toEqual(newer);
    await settleMount();

    expect(callsTo(MONITOR_GET)).toBe(1);
  });

  it("manual refresh still syncs with GitHub right after a seeded mount", async () => {
    vi.setSystemTime(SUNDAY);
    const { fetchMock, callsTo } = stubApi();

    const { result } = renderHook(() => usePrMonitorSync(monitorOk()));
    await act(async () => {
      await result.current.refresh();
    });

    expect(callsTo(MONITOR_MANUAL)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("load and reload still fetch right after a seeded mount", async () => {
    vi.setSystemTime(SUNDAY);
    const { callsTo } = stubApi();

    const { result } = renderHook(() => usePrMonitorSync(monitorOk()));
    await act(async () => {
      await result.current.reload();
    });
    await act(async () => {
      await result.current.load();
    });

    expect(callsTo(MONITOR_GET)).toBe(2);
  });
});

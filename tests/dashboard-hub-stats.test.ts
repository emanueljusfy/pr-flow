import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDashboardHubStats } from "@/modules/dashboard/lib/dashboard-hub-stats";
import { savePrMonitorLastSync } from "@/modules/prs/lib/pr-monitor-cache";
import { savePrReviewerQueueLastSync } from "@/modules/prs/lib/pr-reviewer-queue-cache";
import { resetPrSyncStores } from "@/modules/prs/lib/pr-sync-stores";
import type { PrApiSuccess, ReviewerQueueApiSuccess } from "@/modules/prs/lib/domain";

const syncedAt = { fetchedAt: "2026-05-29T12:00:00.000Z", githubLogin: "dev" };

/** Answers the two PR endpoints; Jira is always unavailable. */
function stubPrEndpoints(monitor: { ok: boolean; body: unknown }, queue: { ok: boolean; body: unknown }) {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/api/prs/reviewer-queue")) {
        return Promise.resolve({ ok: queue.ok, status: queue.ok ? 200 : 500, json: async () => queue.body });
      }
      if (url.includes("/api/prs")) {
        return Promise.resolve({ ok: monitor.ok, status: monitor.ok ? 200 : 500, json: async () => monitor.body });
      }
      return Promise.resolve({ ok: false, status: 503 });
    })
  );
}

describe("fetchDashboardHubStats", () => {
  afterEach(() => {
    resetPrSyncStores();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("agrega PRs e tickets da sprint ativa no Jira", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/prs")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ status: "ok", data: [{ id: "1" }] })
          });
        }
        if (url.includes("/api/jira/sprints")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              sprints: [
                { id: 42, name: "Sprint 12", state: "active", startDate: null, endDate: null }
              ]
            })
          });
        }
        if (url.includes("/api/jira/issues")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              issues: [{ key: "JOR-1" }, { key: "JOR-2" }, { key: "JOR-3" }]
            })
          });
        }
        return Promise.resolve({ ok: false });
      })
    );

    const stats = await fetchDashboardHubStats();

    expect(stats.openPrs).toBe(1);
    expect(stats.jiraSprintTickets).toBe(3);
    expect(stats.jiraSprintLabel).toBe("Sprint 12");
    expect(String(vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes("/api/jira/issues"))?.[0])).toContain(
      "sprint=42"
    );
  });

  it("conta PRs pendentes de revisão na fila do revisor", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/prs/reviewer-queue")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              status: "ok",
              data: [
                { id: "1", myReviewStatus: "pending" },
                { id: "2", myReviewStatus: "pending" },
                { id: "3", myReviewStatus: "reviewed" }
              ],
              fetchedAt: "2026-05-29T12:00:00.000Z",
              githubLogin: "dev"
            })
          });
        }
        if (url.includes("/api/prs")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ status: "ok", data: [] })
          });
        }
        if (url.includes("/api/jira/sprints")) {
          return Promise.resolve({ ok: false });
        }
        return Promise.resolve({ ok: false });
      })
    );

    const stats = await fetchDashboardHubStats();

    expect(stats.pendingReviews).toBe(2);
  });

  it("keeps the last known counts when the API answers with a stale snapshot", async () => {
    stubPrEndpoints(
      {
        ok: true,
        body: { status: "stale", message: "sync failed", ...syncedAt, data: [{ id: "1" }, { id: "2" }, { id: "3" }] }
      },
      {
        ok: true,
        body: {
          status: "stale",
          message: "sync failed",
          ...syncedAt,
          data: [
            { id: "1", myReviewStatus: "pending" },
            { id: "2", myReviewStatus: "reviewed" }
          ]
        }
      }
    );

    const stats = await fetchDashboardHubStats();

    expect(stats.openPrs).toBe(3);
    expect(stats.pendingReviews).toBe(1);
  });

  it("falls back to the last successful response held by the stores when the request fails", async () => {
    savePrMonitorLastSync({ status: "ok", ...syncedAt, data: [{ id: "1" }, { id: "2" }] } as unknown as PrApiSuccess);
    savePrReviewerQueueLastSync({
      status: "ok",
      ...syncedAt,
      data: [
        { id: "1", myReviewStatus: "pending" },
        { id: "2", myReviewStatus: "pending" }
      ]
    } as unknown as ReviewerQueueApiSuccess);
    resetPrSyncStores();
    const failure = { ok: false, body: { status: "error", message: "boom" } };
    stubPrEndpoints(failure, failure);

    const stats = await fetchDashboardHubStats();

    expect(stats.openPrs).toBe(2);
    expect(stats.pendingReviews).toBe(2);
  });

  it("reports the counts as unavailable, not zero, when there is no data at all", async () => {
    const failure = { ok: true, body: { status: "error", message: "boom" } };
    stubPrEndpoints(failure, failure);

    const stats = await fetchDashboardHubStats();

    expect(stats.openPrs).toBeNull();
    expect(stats.pendingReviews).toBeNull();
  });
});

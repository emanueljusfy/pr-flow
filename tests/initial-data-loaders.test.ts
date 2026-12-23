import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadInitialData } from "@/modules/app/lib/initial-data";
import { PrCacheNotReadyError } from "@/modules/prs/lib/pr-cache-errors";

const getMonitorFromCache = vi.fn();
const getReviewerQueueFromCache = vi.fn();
const getJiraSprintsFromCache = vi.fn();
const getJiraIssuesFromCache = vi.fn();
const getDashboardBriefing = vi.fn();
const getJournalStreakSnapshot = vi.fn();

vi.mock("@/modules/prs/lib/pr-read-service", () => ({
  getMonitorFromCache: () => getMonitorFromCache(),
  getReviewerQueueFromCache: () => getReviewerQueueFromCache()
}));
vi.mock("@/modules/jira/lib/jira-read-service", () => ({
  getJiraSprintsFromCache: () => getJiraSprintsFromCache(),
  getJiraIssuesFromCache: (filter: string) => getJiraIssuesFromCache(filter)
}));
vi.mock("@/modules/dashboard/lib/dashboard-briefing-service", () => ({
  getDashboardBriefing: () => getDashboardBriefing()
}));
vi.mock("@/modules/journal/lib/journal-streak-service", () => ({
  getJournalStreakSnapshot: () => getJournalStreakSnapshot()
}));

const activeSprint = { id: 7, name: "Sprint 7", state: "active", startDate: null, endDate: null };
const streak = { currentStreak: 1, today: "2026-05-28", todayPending: false, strip: [] };
const briefing = { status: "not_generated", day: "2026-05-28", previousBusinessDay: "2026-05-27" };

describe("loadInitialData", () => {
  it("returns the value as the JSON an API route would send", async () => {
    const value = await loadInitialData(async () => ({ at: new Date("2026-05-28T12:00:00.000Z") }));
    expect(value).toEqual({ at: "2026-05-28T12:00:00.000Z" });
  });

  it("returns null instead of throwing when the read fails", async () => {
    await expect(
      loadInitialData(async () => {
        throw new PrCacheNotReadyError();
      })
    ).resolves.toBeNull();
    await expect(
      loadInitialData(async () => {
        throw new Error("SQLITE_CANTOPEN");
      })
    ).resolves.toBeNull();
  });
});

describe("loadDashboardInitialData", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getMonitorFromCache.mockResolvedValue({ status: "ok", data: [{ id: "1" }, { id: "2" }] });
    getReviewerQueueFromCache.mockResolvedValue({
      status: "ok",
      data: [{ myReviewStatus: "pending" }, { myReviewStatus: "reviewed" }]
    });
    getJiraSprintsFromCache.mockResolvedValue({ sprints: [activeSprint] });
    getJiraIssuesFromCache.mockResolvedValue({ issues: [{ key: "A-1" }, { key: "A-2" }, { key: "A-3" }] });
    getDashboardBriefing.mockResolvedValue(briefing);
    getJournalStreakSnapshot.mockResolvedValue(streak);
  });

  async function load() {
    const { loadDashboardInitialData } = await import("@/modules/dashboard/lib/dashboard-initial-data");
    return loadDashboardInitialData();
  }

  it("reads counters, briefing and streak from the local read services", async () => {
    await expect(load()).resolves.toEqual({
      hubStats: {
        openPrs: 2,
        pendingReviews: 1,
        jiraSprintTickets: 3,
        jiraSprintLabel: "Sprint 7"
      },
      briefing,
      streak
    });
    expect(getJiraIssuesFromCache).toHaveBeenCalledWith("7");
  });

  it("reports no sprint tickets without querying issues when no sprint is active", async () => {
    getJiraSprintsFromCache.mockResolvedValue({ sprints: [] });

    const data = await load();

    expect(data.hubStats).toMatchObject({ jiraSprintTickets: 0, jiraSprintLabel: null });
    expect(getJiraIssuesFromCache).not.toHaveBeenCalled();
  });

  it("seeds the last known PR counts from stale snapshots", async () => {
    getMonitorFromCache.mockResolvedValue({ status: "stale", message: "sync failed", data: [{ id: "1" }, { id: "2" }] });
    getReviewerQueueFromCache.mockResolvedValue({
      status: "stale",
      message: "sync failed",
      data: [{ myReviewStatus: "pending" }, { myReviewStatus: "pending" }, { myReviewStatus: "reviewed" }]
    });

    const data = await load();

    expect(data.hubStats).toMatchObject({ openPrs: 2, pendingReviews: 2 });
  });

  it("seeds unavailable PR counts, not zero, when the sync failed without cached data", async () => {
    getMonitorFromCache.mockResolvedValue({ status: "error", message: "boom" });
    getReviewerQueueFromCache.mockResolvedValue({ status: "unauthenticated", message: "no token" });

    const data = await load();

    expect(data.hubStats).toMatchObject({ openPrs: null, pendingReviews: null });
  });

  it("keeps the pieces that worked when one source fails", async () => {
    getMonitorFromCache.mockRejectedValue(new PrCacheNotReadyError());
    getJiraSprintsFromCache.mockRejectedValue(new Error("Jira not configured"));

    const data = await load();

    expect(data.hubStats).toEqual({
      openPrs: null,
      pendingReviews: 1,
      jiraSprintTickets: null,
      jiraSprintLabel: null
    });
    expect(data.streak).toEqual(streak);
  });

  it("returns only nulls, without throwing, when the database is unavailable", async () => {
    const dbDown = new Error("unable to open database file");
    for (const mock of [
      getMonitorFromCache,
      getReviewerQueueFromCache,
      getJiraSprintsFromCache,
      getJiraIssuesFromCache,
      getDashboardBriefing,
      getJournalStreakSnapshot
    ]) {
      mock.mockRejectedValue(dbDown);
    }

    await expect(load()).resolves.toEqual({ hubStats: null, briefing: null, streak: null });
  });

  it("does not seed briefing states that the client must report itself", async () => {
    getDashboardBriefing.mockResolvedValue({ status: "error", message: "Data inválida." });

    expect((await load()).briefing).toBeNull();
  });
});

describe("loadJiraPageInitialData", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  async function load() {
    const { loadJiraPageInitialData } = await import("@/modules/jira/lib/jira-initial-data");
    return loadJiraPageInitialData();
  }

  it("loads the sprints and the issues of the default sprint filter", async () => {
    const sprints = { sprints: [activeSprint] };
    const issues = { issues: [{ key: "A-1" }] };
    getJiraSprintsFromCache.mockResolvedValue(sprints);
    getJiraIssuesFromCache.mockResolvedValue(issues);

    await expect(load()).resolves.toEqual({ sprints, issues });
    expect(getJiraIssuesFromCache).toHaveBeenCalledWith("7");
  });

  it("returns null when the Jira cache cannot be read", async () => {
    getJiraSprintsFromCache.mockRejectedValue(new Error("Jira not configured"));

    await expect(load()).resolves.toBeNull();
  });
});

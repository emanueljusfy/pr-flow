import type { JiraIssuesResponse, JiraSprintsResponse } from "@/modules/jira/lib/domain";
import { resolveDefaultSprintFilter } from "@/modules/jira/lib/jira-sprint-filter";
import type { ReviewerQueuePr } from "@/modules/prs/lib/domain";
import { prMonitorStore, prReviewerQueueStore } from "@/modules/prs/lib/pr-sync-stores";

export type DashboardHubStats = {
  openPrs: number | null;
  pendingReviews: number | null;
  jiraSprintTickets: number | null;
  jiraSprintLabel: string | null;
};

export const emptyDashboardHubStats: DashboardHubStats = {
  openPrs: null,
  pendingReviews: null,
  jiraSprintTickets: null,
  jiraSprintLabel: null
};

type SnapshotWithData<TItem> = { status: string; data?: TItem[] };

/** Rows of a snapshot that still carries data: fresh ("ok") or the last good one ("stale"). */
function lastKnownRows<TItem>(body: SnapshotWithData<TItem> | null): TItem[] | null {
  if (!body || (body.status !== "ok" && body.status !== "stale")) {
    return null;
  }
  return Array.isArray(body.data) ? body.data : null;
}

/**
 * Open PR count shown on the hub. A stale snapshot still counts (it is the last known list);
 * `null` means there is no data to count, which the hub shows as unavailable instead of zero.
 */
export function openPrCountFromMonitor(body: SnapshotWithData<unknown> | null): number | null {
  return lastKnownRows(body)?.length ?? null;
}

/** Reviews still pending for the user, from a fresh or stale queue; `null` when there is no data. */
export function pendingReviewCountFromQueue(
  body: SnapshotWithData<Pick<ReviewerQueuePr, "myReviewStatus">> | null
): number | null {
  return lastKnownRows(body)?.filter((pr) => pr.myReviewStatus === "pending").length ?? null;
}

export function activeSprintLabel(sprints: JiraSprintsResponse["sprints"]): string | null {
  return sprints.find((sprint) => sprint.state === "active")?.name ?? null;
}

async function fetchJiraSprintStats(
  signal?: AbortSignal
): Promise<Pick<DashboardHubStats, "jiraSprintTickets" | "jiraSprintLabel">> {
  const sprintsRes = await fetch("/api/jira/sprints", { signal, cache: "no-store" });
  if (sprintsRes.status === 503) {
    return { jiraSprintTickets: null, jiraSprintLabel: null };
  }
  if (!sprintsRes.ok) {
    return { jiraSprintTickets: null, jiraSprintLabel: null };
  }

  const sprintsBody = (await sprintsRes.json()) as JiraSprintsResponse;
  const sprintFilter = resolveDefaultSprintFilter(sprintsBody.sprints);
  if (sprintFilter === "all") {
    return { jiraSprintTickets: 0, jiraSprintLabel: null };
  }

  const sprintLabel = activeSprintLabel(sprintsBody.sprints);

  const params = new URLSearchParams({ sprint: sprintFilter });
  const issuesRes = await fetch(`/api/jira/issues?${params}`, { signal, cache: "no-store" });
  if (!issuesRes.ok) {
    return { jiraSprintTickets: null, jiraSprintLabel: sprintLabel };
  }

  const issuesBody = (await issuesRes.json()) as JiraIssuesResponse;
  return {
    jiraSprintTickets: issuesBody.issues.length,
    jiraSprintLabel: sprintLabel
  };
}

/** PR numbers come from the shared stores, so the hub reuses what the app-wide sync holds. */
const PR_DATA_MAX_AGE_MS = 30_000;

export async function fetchDashboardHubStats(
  signal?: AbortSignal
): Promise<DashboardHubStats> {
  const [prs, reviewerQueue, jiraStats] = await Promise.all([
    prMonitorStore.ensureFresh(PR_DATA_MAX_AGE_MS),
    prReviewerQueueStore.ensureFresh(PR_DATA_MAX_AGE_MS),
    fetchJiraSprintStats(signal)
  ]);

  const next: DashboardHubStats = { ...emptyDashboardHubStats, ...jiraStats };

  // A failed silent request resolves to null (or to a dataless error): the last successful
  // response the store still holds is then the best known count.
  next.openPrs =
    openPrCountFromMonitor(prs) ?? openPrCountFromMonitor(prMonitorStore.getSnapshot().lastOk);
  next.pendingReviews =
    pendingReviewCountFromQueue(reviewerQueue) ??
    pendingReviewCountFromQueue(prReviewerQueueStore.getSnapshot().lastOk);

  return next;
}

import type { JiraIssuesResponse, JiraSprintsResponse } from "@/modules/jira/lib/domain";
import { resolveDefaultSprintFilter } from "@/modules/jira/lib/jira-sprint-filter";
import type { PrApiResponse, ReviewerQueueApiResponse } from "@/modules/prs/lib/domain";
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

/** Open PR count shown on the hub; only a fresh ("ok") monitor snapshot counts. */
export function openPrCountFromMonitor(body: Pick<PrApiResponse, "status"> & { data?: unknown }): number {
  return body.status === "ok" && Array.isArray(body.data) ? body.data.length : 0;
}

/** Reviews still pending for the user, or `null` when the queue snapshot is not fresh. */
export function pendingReviewCountFromQueue(body: ReviewerQueueApiResponse): number | null {
  if (body.status !== "ok") {
    return null;
  }
  return body.data.filter((pr) => pr.myReviewStatus === "pending").length;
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

  if (prs) {
    next.openPrs = openPrCountFromMonitor(prs);
  }

  if (reviewerQueue) {
    next.pendingReviews = pendingReviewCountFromQueue(reviewerQueue);
  }

  return next;
}

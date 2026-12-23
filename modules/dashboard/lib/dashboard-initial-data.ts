import { loadInitialData } from "@/modules/app/lib/initial-data";
import { isDashboardBriefingSeed } from "@/modules/dashboard/lib/dashboard-briefing-seed";
import { getDashboardBriefing } from "@/modules/dashboard/lib/dashboard-briefing-service";
import {
  activeSprintLabel,
  openPrCountFromMonitor,
  pendingReviewCountFromQueue,
  type DashboardHubStats
} from "@/modules/dashboard/lib/dashboard-hub-stats";
import type { DashboardInitialData } from "@/modules/dashboard/lib/dashboard-initial-data-types";
import { parseJiraSprintFilter } from "@/modules/jira/lib/jira-jql";
import { getJiraIssuesFromCache, getJiraSprintsFromCache } from "@/modules/jira/lib/jira-read-service";
import { resolveDefaultSprintFilter } from "@/modules/jira/lib/jira-sprint-filter";
import { getJournalStreakSnapshot } from "@/modules/journal/lib/journal-streak-service";
import { getMonitorFromCache, getReviewerQueueFromCache } from "@/modules/prs/lib/pr-read-service";

type JiraSprintStats = Pick<DashboardHubStats, "jiraSprintTickets" | "jiraSprintLabel">;

/** Same rules as `fetchJiraSprintStats` on the client, read from the Jira cache. */
async function loadJiraSprintStats(): Promise<JiraSprintStats> {
  const sprints = await loadInitialData(getJiraSprintsFromCache);
  if (!sprints) {
    return { jiraSprintTickets: null, jiraSprintLabel: null };
  }

  const sprintFilter = resolveDefaultSprintFilter(sprints.sprints);
  if (sprintFilter === "all") {
    return { jiraSprintTickets: 0, jiraSprintLabel: null };
  }

  const issues = await loadInitialData(() => getJiraIssuesFromCache(parseJiraSprintFilter(sprintFilter)));
  return {
    jiraSprintTickets: issues ? issues.issues.length : null,
    jiraSprintLabel: activeSprintLabel(sprints.sprints)
  };
}

/**
 * Hub counters from the local caches (same read services as the API routes).
 * Returns `null` when nothing could be read, so the hub keeps its client fetch.
 */
export async function loadDashboardHubStats(): Promise<DashboardHubStats | null> {
  const [monitor, queue, jira] = await Promise.all([
    loadInitialData(getMonitorFromCache),
    loadInitialData(getReviewerQueueFromCache),
    loadJiraSprintStats()
  ]);

  if (!monitor && !queue && jira.jiraSprintTickets === null) {
    return null;
  }

  return {
    openPrs: monitor ? openPrCountFromMonitor(monitor) : null,
    pendingReviews: queue ? pendingReviewCountFromQueue(queue) : null,
    ...jira
  };
}

/** Everything /dashboard can read from SQLite before the first paint. Never throws. */
export async function loadDashboardInitialData(): Promise<DashboardInitialData> {
  const [hubStats, briefing, streak] = await Promise.all([
    loadDashboardHubStats(),
    loadInitialData(() => getDashboardBriefing()),
    loadInitialData(() => getJournalStreakSnapshot())
  ]);

  return {
    hubStats,
    briefing: briefing && isDashboardBriefingSeed(briefing) ? briefing : null,
    streak
  };
}

import { loadInitialData } from "@/modules/app/lib/initial-data";
import type { JiraPageInitialData } from "@/modules/jira/components/jira-page";
import { parseJiraSprintFilter } from "@/modules/jira/lib/jira-jql";
import { getJiraIssuesFromCache, getJiraSprintsFromCache } from "@/modules/jira/lib/jira-read-service";
import { resolveDefaultSprintFilter } from "@/modules/jira/lib/jira-sprint-filter";

/**
 * Sprints and the issues of the default sprint filter from the Jira cache.
 * `null` (Jira not configured, cache not ready, DB failure) keeps the client fetch,
 * which is what reports those states to the user.
 */
export async function loadJiraPageInitialData(): Promise<JiraPageInitialData | null> {
  return loadInitialData(async () => {
    const sprints = await getJiraSprintsFromCache();
    const sprintFilter = resolveDefaultSprintFilter(sprints.sprints);
    const issues = await getJiraIssuesFromCache(parseJiraSprintFilter(sprintFilter));
    return { sprints, issues };
  });
}

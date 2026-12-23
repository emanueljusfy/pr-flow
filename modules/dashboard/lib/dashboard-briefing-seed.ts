import type {
  DashboardBriefingNotGenerated,
  DashboardBriefingResponse,
  DashboardBriefingSuccess
} from "@/modules/dashboard/lib/dashboard-briefing-types";

/** Briefing states that carry their day and can seed the first render from the server. */
export type DashboardBriefingSeed = DashboardBriefingSuccess | DashboardBriefingNotGenerated;

export function isDashboardBriefingSeed(
  response: DashboardBriefingResponse
): response is DashboardBriefingSeed {
  return response.status === "ok" || response.status === "not_generated";
}

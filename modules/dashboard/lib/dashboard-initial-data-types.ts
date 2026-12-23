import type { DashboardBriefingSeed } from "@/modules/dashboard/lib/dashboard-briefing-seed";
import type { DashboardHubStats } from "@/modules/dashboard/lib/dashboard-hub-stats";
import type { JournalStreakSnapshot } from "@/modules/journal/lib/journal-streak";

/** Server-read seeds for /dashboard. `null` means "not available, fetch on the client". */
export type DashboardInitialData = {
  hubStats: DashboardHubStats | null;
  briefing: DashboardBriefingSeed | null;
  streak: JournalStreakSnapshot | null;
};

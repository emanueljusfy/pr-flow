"use client";

import { DashboardBriefingWidget } from "@/modules/dashboard/components/dashboard-briefing-widget";
import { DashboardGreeting } from "@/modules/dashboard/components/dashboard-greeting";
import { DashboardHub } from "@/modules/dashboard/components/dashboard-hub";
import type { DashboardInitialData } from "@/modules/dashboard/lib/dashboard-initial-data-types";
import { DashboardDayCalendarWidget } from "@/modules/day-calendar/components/dashboard-day-calendar-widget";
import { DashboardJournalStreakWidget } from "@/modules/journal/components/dashboard-journal-streak-widget";
import { ptBR } from "@/modules/messages/pt-BR";
import { DashboardShortcutDeck } from "@/modules/shortcut-deck/components/dashboard-shortcut-deck";
import { DashboardVacationWidget } from "@/modules/vacation-countdown/components/dashboard-vacation-widget";

type DashboardPageProps = {
  /** Local SQLite reads done on the server; each missing piece falls back to a client fetch. */
  initialData?: DashboardInitialData;
};

export function DashboardPage({ initialData }: DashboardPageProps) {
  return (
    <div className="space-y-6">
      <DashboardGreeting />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,24rem)]">
        <div
          className="flex min-w-0 flex-col gap-4"
          role="region"
          aria-label={ptBR.dashboard.mainColumnAriaLabel}
          data-testid="dashboard-main-column"
        >
          <DashboardHub initialStats={initialData?.hubStats} />
          <DashboardBriefingWidget initialBriefing={initialData?.briefing} />
        </div>

        <aside
          className="flex min-w-0 flex-col gap-4"
          aria-label={ptBR.dashboard.sideRailAriaLabel}
          data-testid="dashboard-side-rail"
        >
          <DashboardDayCalendarWidget />
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
            <DashboardJournalStreakWidget initialStreak={initialData?.streak} />
            <DashboardVacationWidget />
          </div>
          <DashboardShortcutDeck />
        </aside>
      </div>
    </div>
  );
}

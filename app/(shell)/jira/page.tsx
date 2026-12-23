import { PageHeader } from "@/components/layout/page-header";
import { getDayCalendarTimeZone } from "@/modules/day-calendar/lib/day-calendar-timezone";
import { JiraPage } from "@/modules/jira/components/jira-page";
import { loadJiraPageInitialData } from "@/modules/jira/lib/jira-initial-data";

// The Jira cache changes on every sync: always render per request.
export const dynamic = "force-dynamic";

export default async function JiraRoutePage() {
  const initialData = await loadJiraPageInitialData();

  return (
    <div className="app-shell">
      <PageHeader
        title="Jira"
        description="Tickets em aberto atribuídos ao seu usuário no Jira Cloud (JIRA_EMAIL)."
      />
      <JiraPage initialData={initialData} timeZone={getDayCalendarTimeZone()} />
    </div>
  );
}

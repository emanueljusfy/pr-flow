import { PageHeader } from "@/components/layout/page-header";
import { DashboardPage } from "@/modules/dashboard/components/dashboard-page";
import { loadDashboardInitialData } from "@/modules/dashboard/lib/dashboard-initial-data";

// Counters, briefing and streak change with every sync/note: always render per request.
export const dynamic = "force-dynamic";

export default async function DashboardRoutePage() {
  // Only local SQLite reads; calendar (iCal) and weather stay client-side so an
  // external service can never hold the page back.
  const initialData = await loadDashboardInitialData();

  return (
    <div className="app-shell">
      <PageHeader
        title="Dashboard"
        description="Resumo executivo do dia, atalhos dos módulos e tickets Jira da sprint atual."
      />
      <DashboardPage initialData={initialData} />
    </div>
  );
}

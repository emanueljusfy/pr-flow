import { PageHeader } from "@/components/layout/page-header";
import { loadInitialData } from "@/modules/app/lib/initial-data";
import { PrMonitorPage } from "@/modules/prs/components/pr-monitor-page";
import { getMonitorFromCache } from "@/modules/prs/lib/pr-read-service";
import { isSlackConfigured } from "@/modules/slack/lib/slack-config";

// The monitor snapshot changes on every sync: always render per request.
export const dynamic = "force-dynamic";

export default async function PrsPage() {
  // `null` (cache not ready, DB unavailable) keeps the client fetch + localStorage fallback.
  const initialResponse = await loadInitialData(getMonitorFromCache);

  return (
    <div className="app-shell">
      <PageHeader
        title="Minhas PRs"
        description="Acompanhe reviewers, status e sincronização das suas pull requests abertas."
      />
      <PrMonitorPage slackConfigured={isSlackConfigured()} initialResponse={initialResponse} />
    </div>
  );
}

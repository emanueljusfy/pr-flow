import { PageHeader } from "@/components/layout/page-header";
import { loadInitialData } from "@/modules/app/lib/initial-data";
import { PrReviewerQueuePage } from "@/modules/prs/components/pr-reviewer-queue-page";
import { getReviewerQueueFromCache } from "@/modules/prs/lib/pr-read-service";

// The queue snapshot changes on every sync: always render per request.
export const dynamic = "force-dynamic";

export default async function PrReviewerQueueRoutePage() {
  // `null` (cache not ready, DB unavailable) keeps the client fetch + localStorage fallback.
  const initialResponse = await loadInitialData(getReviewerQueueFromCache);

  return (
    <div className="app-shell">
      <PageHeader
        title="Para revisar"
        description="Fila pessoal de code review — priorize o que falta avaliar e abra direto no GitHub."
      />
      <PrReviewerQueuePage initialResponse={initialResponse} />
    </div>
  );
}

import { RouteLoadingShell } from "@/components/layout/page-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";
import { PrReviewerQueueSkeleton } from "@/modules/prs/components/pr-reviewer-queue-skeleton";

export default function PrReviewerQueueLoading() {
  return (
    <RouteLoadingShell label={ptBR.loadingStates.reviewQueue}>
      <PrReviewerQueueSkeleton />
    </RouteLoadingShell>
  );
}

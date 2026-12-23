import { RouteLoadingShell } from "@/components/layout/page-skeleton";
import { JournalPageSkeleton } from "@/modules/journal/components/journal-page-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

export default function JournalLoading() {
  return (
    <RouteLoadingShell label={ptBR.loadingStates.journal}>
      <JournalPageSkeleton />
    </RouteLoadingShell>
  );
}

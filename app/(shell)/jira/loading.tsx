import { RouteLoadingShell } from "@/components/layout/page-skeleton";
import { JiraPageSkeleton } from "@/modules/jira/components/jira-page-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

export default function JiraLoading() {
  return (
    <RouteLoadingShell label={ptBR.loadingStates.jira}>
      <JiraPageSkeleton />
    </RouteLoadingShell>
  );
}

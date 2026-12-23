import { RouteLoadingShell } from "@/components/layout/page-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";
import { PrMonitorSkeleton } from "@/modules/prs/components/pr-monitor-skeleton";

export default function PrsLoading() {
  return (
    <RouteLoadingShell label={ptBR.loadingStates.prMonitor}>
      <PrMonitorSkeleton />
    </RouteLoadingShell>
  );
}

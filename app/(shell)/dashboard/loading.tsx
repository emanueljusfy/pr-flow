import { RouteLoadingShell } from "@/components/layout/page-skeleton";
import { DashboardSkeleton } from "@/modules/dashboard/components/dashboard-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

export default function DashboardLoading() {
  return (
    <RouteLoadingShell label={ptBR.loadingStates.dashboard}>
      <DashboardSkeleton />
    </RouteLoadingShell>
  );
}

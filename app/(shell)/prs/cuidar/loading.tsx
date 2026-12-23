import { PageContentSkeleton, RouteLoadingShell } from "@/components/layout/page-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

// Without this file the segment would inherit the /prs monitor skeleton.
export default function PrCareLoading() {
  return (
    <RouteLoadingShell
      label={ptBR.loadingStates.prCare}
      className="flex min-h-0 flex-1 flex-col overflow-hidden pb-4"
      headerClassName="mb-3 shrink-0"
    >
      <PageContentSkeleton className="mb-3 shrink-0 p-3" />
      <PageContentSkeleton className="min-h-[320px] flex-1" />
    </RouteLoadingShell>
  );
}

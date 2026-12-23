import { PageContentSkeleton, RouteLoadingShell } from "@/components/layout/page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

// This route reads the PR comments from GitHub on the server, so the wait can be visible.
export default function PrDecisionsLoading() {
  return (
    <RouteLoadingShell label={ptBR.loadingStates.prDecisions} withHeader={false} className="app-shell">
      <Skeleton className="mb-3 h-4 w-48" />
      <Skeleton className="mb-2 h-7 w-80 max-w-full" />
      <Skeleton className="mb-6 h-5 w-56" />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <PageContentSkeleton />
          <PageContentSkeleton />
        </div>
        <div className="flex w-full flex-col gap-4 lg:w-80 xl:w-96">
          <PageContentSkeleton />
        </div>
      </div>
    </RouteLoadingShell>
  );
}

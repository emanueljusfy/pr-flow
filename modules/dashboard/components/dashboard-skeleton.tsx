import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";

function HubCardSkeleton() {
  return (
    <Surface className="flex h-full flex-col gap-4 p-4">
      <Skeleton className="size-9 rounded-lg" />
      <Skeleton className="h-4 w-28" />
      <div className="space-y-2">
        <Skeleton className="h-9 w-14" />
        <Skeleton className="h-3.5 w-20" />
      </div>
    </Surface>
  );
}

function PanelSkeleton({ lines }: { lines: number }) {
  return (
    <Surface className="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-lg" />
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: lines }, (_, index) => (
          <Skeleton key={index} className={index === lines - 1 ? "h-4 w-2/3" : "h-4 w-full"} />
        ))}
      </div>
    </Surface>
  );
}

function CompactWidgetSkeleton() {
  return (
    <Surface className="flex items-center gap-2.5 p-3">
      <Skeleton className="size-8 rounded-md" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-3 w-32" />
      </div>
    </Surface>
  );
}

/** Mirrors the /dashboard layout: greeting, main column (hub + briefing) and side rail. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-hidden data-testid="dashboard-skeleton">
      <div className="flex min-h-12 flex-col justify-end gap-1">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-7 w-32" />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,24rem)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <HubCardSkeleton />
            <HubCardSkeleton />
          </div>
          <PanelSkeleton lines={5} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <PanelSkeleton lines={3} />
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
            <CompactWidgetSkeleton />
            <CompactWidgetSkeleton />
          </div>
          <PanelSkeleton lines={2} />
        </div>
      </div>
    </div>
  );
}

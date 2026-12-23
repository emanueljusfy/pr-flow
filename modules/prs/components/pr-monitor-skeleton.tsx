import { Skeleton } from "@/components/ui/skeleton";

function PrCardSkeleton() {
  return (
    <section className="panel pr-card">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-3 h-5 w-full" />
      <Skeleton className="mt-2 h-5 w-[80%]" />
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>
    </section>
  );
}

/** Mirrors the /prs layout: insights panel, toolbar and the card grid. */
export function PrMonitorSkeleton() {
  return (
    <section className="list-section" aria-hidden data-testid="pr-monitor-skeleton">
      <section className="panel flex flex-col gap-3 p-4">
        <Skeleton className="h-4 w-44" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-[62px] rounded-lg" />
          ))}
        </div>
      </section>

      <div className="space-y-4">
        <section className="panel status-row flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-8 w-28" />
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-40" />
          </div>
        </section>

        <section className="cards-grid">
          {Array.from({ length: 4 }, (_, index) => (
            <PrCardSkeleton key={index} />
          ))}
        </section>
      </div>
    </section>
  );
}

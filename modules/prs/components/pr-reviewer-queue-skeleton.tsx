import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";

function ReviewQueueCardSkeleton() {
  return (
    <Surface className="review-queue-card review-queue-card--skeleton p-0">
      <div className="review-queue-card__main">
        <Skeleton className="h-4 w-28 rounded-md" />
        <Skeleton className="mt-3 h-5 w-full rounded-md" />
        <Skeleton className="mt-2 h-5 w-[84%] rounded-md" />
        <Skeleton className="mt-4 h-4 w-32 rounded-md" />
      </div>
    </Surface>
  );
}

/** Mirrors the /prs/reviews layout: toolbar with filters and the queue grid. */
export function PrReviewerQueueSkeleton() {
  return (
    <section className="review-queue-page flex flex-col gap-4" aria-label="Fila de revisão">
      <Surface className="review-queue-page__toolbar panel overflow-hidden p-0">
        <div className="review-queue-page__toolbar-head">
          <Skeleton className="h-4 w-40 rounded-md" />
          <Skeleton className="mt-2 h-4 w-64 max-w-full rounded-md" />
        </div>
        <div className="review-queue-page__toolbar-body">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-28 rounded-full" />
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </div>
      </Surface>
      <ul className="review-queue-page__grid" aria-hidden>
        {Array.from({ length: 4 }).map((_, index) => (
          <li key={index}>
            <ReviewQueueCardSkeleton />
          </li>
        ))}
      </ul>
    </section>
  );
}

import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";

/** Mirrors the /journal layout: day navigation bar and the note editor. */
export function JournalPageSkeleton() {
  return (
    <div className="journal-page space-y-5" aria-hidden>
      <Surface variant="inset" className="journal-nav p-3 md:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Skeleton className="size-7" />
            <Skeleton className="h-7 w-44" />
            <Skeleton className="size-7" />
          </div>
          <Skeleton className="h-7 w-24" />
        </div>
      </Surface>
      <Surface className="space-y-3 p-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[90%]" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-40 w-full" />
      </Surface>
    </div>
  );
}

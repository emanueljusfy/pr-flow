import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";

export function JiraIssueCardSkeleton() {
  return (
    <Surface className="jira-issue-card jira-issue-card--skeleton p-4">
      <Skeleton className="h-4 w-24 rounded-md" />
      <Skeleton className="mt-3 h-5 w-full rounded-md" />
      <Skeleton className="mt-2 h-5 w-[88%] rounded-md" />
      <Skeleton className="mt-4 h-4 w-2/3 rounded-md" />
    </Surface>
  );
}

/** Mirrors the /jira layout: toolbar with the sprint filter and the ticket grid. */
export function JiraPageSkeleton() {
  return (
    <section className="jira-page flex min-h-0 flex-1 flex-col gap-4" aria-hidden>
      <Surface className="jira-page__toolbar panel overflow-hidden p-0">
        <div className="jira-page__toolbar-head">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-36 rounded-md" />
            <Skeleton className="h-4 w-56 max-w-full rounded-md" />
          </div>
        </div>
        <div className="jira-page__toolbar-body">
          <Skeleton className="h-8 w-[min(100%,300px)] rounded-md" />
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-7 w-24 rounded-full" />
            <Skeleton className="h-7 w-32 rounded-full" />
          </div>
        </div>
      </Surface>
      <ul className="jira-page__grid">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index}>
            <JiraIssueCardSkeleton />
          </li>
        ))}
      </ul>
    </section>
  );
}

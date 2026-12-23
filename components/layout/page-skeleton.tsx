import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";

/** Placeholder with the same box as `PageHeader` (title + help hint). */
export function PageHeaderSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("mb-5 flex items-center gap-2", className)} aria-hidden>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="size-4 rounded-full" />
    </div>
  );
}

/** Generic content block for routes without a dedicated skeleton. */
export function PageContentSkeleton({ className }: { className?: string }) {
  return (
    <Surface className={cn("space-y-3 p-4", className)} aria-hidden>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-[92%]" />
      <Skeleton className="h-4 w-2/3" />
    </Surface>
  );
}

type RouteLoadingShellProps = {
  /** pt-BR label announced to assistive tech while the route loads. */
  label?: string;
  className?: string;
  headerClassName?: string;
  /** Set to false when a parent layout already renders the page header. */
  withHeader?: boolean;
  children?: ReactNode;
};

/** `app-shell` wrapper for `loading.tsx` files: header placeholder + route skeleton. */
export function RouteLoadingShell({
  label = ptBR.loadingStates.page,
  className,
  headerClassName,
  withHeader = true,
  children
}: RouteLoadingShellProps) {
  return (
    <div
      className={cn(withHeader && "app-shell", className)}
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      {withHeader ? <PageHeaderSkeleton className={headerClassName} /> : null}
      {children ?? <PageContentSkeleton />}
    </div>
  );
}

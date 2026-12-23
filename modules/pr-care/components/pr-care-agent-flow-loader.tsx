"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { ptBR } from "@/modules/messages/pt-BR";

const copy = ptBR.prCare.flow;

/** Same frame as the loaded flow (flex-1 surface, title row, bordered canvas): no layout jump. */
function PrCareAgentFlowSkeleton() {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="pr-care-flow-skeleton"
    >
      <Surface className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3">
        <div className="flex h-7 shrink-0 items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-[var(--app-text)]">{copy.title}</h2>
          <p className="text-xs text-[var(--app-text-muted)]" role="status">
            {copy.loading}
          </p>
        </div>
        <Skeleton className="min-h-0 w-full flex-1 border border-[var(--app-border)]" />
      </Surface>
    </div>
  );
}

/**
 * The graph is browser-only (React Flow measures the DOM) and is drawn from a snapshot fetched
 * after mount, so @xyflow/react stays out of the route's first-load JS.
 */
export const PrCareAgentFlowLoader = dynamic(
  () => import("./pr-care-agent-flow").then((module) => module.PrCareAgentFlow),
  { ssr: false, loading: PrCareAgentFlowSkeleton }
);

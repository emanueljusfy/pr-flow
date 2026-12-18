"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ptBR } from "@/modules/messages/pt-BR";
import { ProcessSequenceDiagram } from "@/modules/process-map/components/process-sequence-diagram";
import { PROCESS_FLOWS } from "@/modules/process-map/lib/process-flows";

const copy = ptBR.processMap;

export function ProcessMapPage() {
  return (
    <Tabs orientation="vertical" defaultValue={PROCESS_FLOWS[0].id} className="flex-col gap-4 lg:flex-row">
      <TabsList
        variant="line"
        aria-label={copy.listLabel}
        className="w-full shrink-0 items-stretch lg:w-60"
      >
        {PROCESS_FLOWS.map((flow) => (
          <TabsTrigger
            key={flow.id}
            value={flow.id}
            className="h-auto flex-none flex-col items-start gap-0.5 px-2.5 py-2 text-left whitespace-normal"
          >
            <span>{flow.title}</span>
            <span className="text-[11px] font-normal text-[var(--app-text-muted)]">
              {copy.stepsCount(flow.steps.filter((step) => step.kind === "message").length)}
            </span>
          </TabsTrigger>
        ))}
      </TabsList>
      {PROCESS_FLOWS.map((flow) => (
        <TabsContent key={flow.id} value={flow.id} className="min-w-0">
          <Surface className="flex flex-col gap-4 p-4">
            <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="text-sm font-semibold text-[var(--app-text)]">{flow.title}</h2>
                <p className="text-[13px] text-[var(--app-text-muted)]">{flow.summary}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5" aria-label={copy.triggersLabel}>
                  {flow.triggers.map((trigger) => (
                    <span
                      key={trigger}
                      className="panel-inset px-2 py-0.5 text-[11px] text-[var(--app-text-muted)]"
                    >
                      {trigger}
                    </span>
                  ))}
                </div>
              </div>
              {flow.href ? (
                <Link href={flow.href} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  {copy.openScreen}
                  <ArrowUpRight />
                </Link>
              ) : null}
            </header>
            <ProcessSequenceDiagram flow={flow} />
          </Surface>
        </TabsContent>
      ))}
    </Tabs>
  );
}

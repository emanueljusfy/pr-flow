"use client";

import type { ComponentType, ReactNode, SVGProps } from "react";
import {
  Bell,
  BookOpen,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Columns3,
  FileWarning,
  GitBranch,
  GitMerge,
  GitPullRequestArrow,
  Hash,
  Loader2,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Tags,
  Ticket,
  UserRound,
  Wrench,
  XCircle,
  type LucideIcon
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ptBR } from "@/modules/messages/pt-BR";
import type { CarePending } from "@/modules/pr-care/lib/domain";
import type { CareAgentNodeStatus } from "@/modules/pr-care/lib/live-graph";
import type { CarePhaseNodeKind } from "@/modules/pr-care/lib/to-flow-elements";
import { cn } from "@/lib/utils";

const copy = ptBR.prCare;
const flow = copy.flow;
const legend = copy.legend;

type LegendIcon = LucideIcon | ComponentType<SVGProps<SVGSVGElement>>;

type LegendItem = {
  key: string;
  Icon: LegendIcon;
  label: string;
  description: string;
  iconClassName?: string;
};

function JiraMark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" className={className} {...props}>
      <path
        fill="currentColor"
        d="M11.53 2.17 6.4 7.3a1.2 1.2 0 0 0 0 1.7l5.13 5.13a.75.75 0 0 0 1.28-.53V2.7a.75.75 0 0 0-1.28-.53Zm.94 19.66 5.13-5.13a1.2 1.2 0 0 0 0-1.7l-5.13-5.13a.75.75 0 0 0-1.28.53v11.9a.75.75 0 0 0 1.28.53Z"
      />
    </svg>
  );
}

const PHASE_ITEMS: LegendItem[] = (
  [
    ["collect", GitBranch, "text-[var(--care-phase-collect)]"],
    ["classify", JiraMark, "text-[var(--care-phase-jira)]"],
    ["lanes", JiraMark, "text-[var(--care-phase-jira)]"],
    ["hygiene", UserRound, "text-[var(--care-phase-hygiene)]"],
    ["channel", Megaphone, "text-[var(--care-phase-channel)]"],
    ["dm", MessageSquare, "text-[var(--care-phase-dm)]"]
  ] as const satisfies ReadonlyArray<readonly [CarePhaseNodeKind, LegendIcon, string]>
).map(([kind, Icon, iconClassName]) => ({
  key: kind,
  Icon,
  label: flow.phase(kind),
  description: legend.phase[kind],
  iconClassName
}));

const AGENT_STATUS_ITEMS: LegendItem[] = (
  [
    ["queued", Clock3, "text-[var(--app-text-muted)]"],
    ["running", Loader2, "text-[var(--brand-bright)]"],
    ["succeeded", CheckCircle2, "text-[#2ecf78]"],
    ["failed", XCircle, "text-[#e25560]"],
    ["ready", GitPullRequestArrow, "text-[#2ecf78]"],
    ["watching", Clock3, "text-[var(--app-text-muted)]"],
    ["merged", GitMerge, "text-[#2ecf78]"]
  ] as const satisfies ReadonlyArray<readonly [CareAgentNodeStatus, LucideIcon, string]>
).map(([status, Icon, iconClassName]) => ({
  key: status,
  Icon,
  label: flow.agentStatus(status),
  description: legend.agentStatus[status],
  iconClassName
}));

const BADGE_ITEMS: LegendItem[] = [
  {
    key: "badge-ready",
    Icon: GitPullRequestArrow,
    label: flow.readyBadge,
    description: legend.badges.ready,
    iconClassName: "text-[#2ecf78]"
  },
  {
    key: "badge-pending-decision",
    Icon: CircleHelp,
    label: flow.pendingDecisionBadge,
    description: legend.badges.pendingDecision,
    iconClassName: "text-[var(--app-text-muted)]"
  },
  {
    key: "badge-pending-action",
    Icon: Wrench,
    label: flow.pendingActionBadge,
    description: legend.badges.pendingAction,
    iconClassName: "text-[var(--app-text-muted)]"
  },
  {
    key: "badge-pending-wait",
    Icon: Clock3,
    label: flow.pendingWaitBadge,
    description: legend.badges.pendingWait,
    iconClassName: "text-[var(--app-text-muted)]"
  },
  {
    key: "badge-awaiting-approval",
    Icon: UserRound,
    label: flow.awaitingApprovalBadge,
    description: legend.badges.awaitingApproval,
    iconClassName: "text-[var(--app-text-muted)]"
  }
];

const PENDING_ITEMS: LegendItem[] = (
  [
    ["conflict", GitMerge],
    ["ci", Wrench],
    ["changes_requested", FileWarning],
    ["comments", MessageSquare],
    ["decision", CircleHelp],
    ["remind_decision", Bell],
    ["recheck_wait", RefreshCw],
    ["classify", Tags],
    ["no_ft", Hash],
    ["lane", Columns3],
    ["hygiene", UserRound],
    ["notify_ready", Megaphone]
  ] as const satisfies ReadonlyArray<readonly [CarePending, LucideIcon]>
).map(([kind, Icon]) => ({
  key: kind,
  Icon,
  label: flow.pending(kind),
  description: legend.pending[kind],
  iconClassName: "text-[var(--app-text-muted)]"
}));

function LegendSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-[var(--app-text-muted)] uppercase">{title}</h3>
      <ul className="flex flex-col gap-2.5">{children}</ul>
    </section>
  );
}

function LegendRow({ item }: { item: LegendItem }) {
  const Icon = item.Icon;
  return (
    <li className="flex gap-2.5" data-testid={`pr-care-legend-item-${item.key}`}>
      <span
        className={cn(
          "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-[var(--app-surface-inset)]",
          item.iconClassName
        )}
        aria-hidden
      >
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-[var(--app-text)]">{item.label}</p>
        <p className="text-xs leading-snug text-[var(--app-text-muted)]">{item.description}</p>
      </div>
    </li>
  );
}

type PrCareFlowLegendProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function PrCareFlowLegendButton({
  open,
  onClick
}: {
  open: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-expanded={open}
      aria-controls="pr-care-legend-sheet"
      onClick={onClick}
    >
      <BookOpen className="size-4" aria-hidden />
      {legend.openLabel}
    </Button>
  );
}

export function PrCareFlowLegendSheet({ open, onOpenChange }: PrCareFlowLegendProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        id="pr-care-legend-sheet"
        side="right"
        className="flex w-full flex-col gap-0 data-[side=right]:sm:max-w-md"
      >
        <SheetHeader className="border-b border-[var(--app-border)] pr-12">
          <SheetTitle className="font-semibold">{legend.title}</SheetTitle>
          <SheetDescription className="text-xs">{legend.sheetDescription}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4" data-testid="pr-care-legend-body">
          <LegendSection title={legend.sections.phases}>
            {PHASE_ITEMS.map((item) => (
              <LegendRow key={item.key} item={item} />
            ))}
          </LegendSection>

          <Separator />

          <LegendSection title={legend.sections.orchestrator}>
            <li className="flex gap-2.5" data-testid="pr-care-legend-item-orchestrator">
              <span
                className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-[var(--brand-dim)] text-[var(--brand-bright)]"
                aria-hidden
              >
                <Loader2 className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--app-text)]">{legend.orchestratorLabel}</p>
                <p className="text-xs leading-snug text-[var(--app-text-muted)]">{legend.orchestrator}</p>
                <ul className="mt-2 flex flex-col gap-1.5 text-xs text-[var(--app-text-muted)]">
                  <li className="flex items-start gap-1.5">
                    <Loader2 className="mt-0.5 size-3 shrink-0 text-[var(--brand-bright)]" aria-hidden />
                    {legend.orchestratorStates.busy}
                  </li>
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-[#2ecf78]" aria-hidden />
                    {legend.orchestratorStates.done}
                  </li>
                  <li className="flex items-start gap-1.5">
                    <XCircle className="mt-0.5 size-3 shrink-0 text-[#e25560]" aria-hidden />
                    {legend.orchestratorStates.failed}
                  </li>
                </ul>
              </div>
            </li>
          </LegendSection>

          <Separator />

          <LegendSection title={legend.sections.tickets}>
            <li className="flex gap-2.5" data-testid="pr-care-legend-item-ticket">
              <span
                className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-[var(--app-surface-inset)] text-[var(--brand-bright)]"
                aria-hidden
              >
                <Ticket className="size-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--app-text)]">{legend.ticketLabel}</p>
                <p className="text-xs leading-snug text-[var(--app-text-muted)]">{legend.ticket}</p>
              </div>
            </li>
          </LegendSection>

          <Separator />

          <LegendSection title={legend.sections.agentStatus}>
            {AGENT_STATUS_ITEMS.map((item) => (
              <LegendRow key={item.key} item={item} />
            ))}
          </LegendSection>

          <Separator />

          <LegendSection title={legend.sections.badges}>
            {BADGE_ITEMS.map((item) => (
              <LegendRow key={item.key} item={item} />
            ))}
          </LegendSection>

          <Separator />

          <LegendSection title={legend.sections.pending}>
            {PENDING_ITEMS.map((item) => (
              <LegendRow key={item.key} item={item} />
            ))}
          </LegendSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}

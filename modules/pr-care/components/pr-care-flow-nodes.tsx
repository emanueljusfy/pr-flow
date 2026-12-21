"use client";

import { useEffect, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type SVGProps } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Bell,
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
import type { CarePending } from "@/modules/pr-care/lib/domain";
import {
  careAgentAwaitingApproval,
  careAgentHasPendingAction,
  careAgentHasPendingDecision,
  careAgentHasPendingWait,
  type CareAgentNodeStatus
} from "@/modules/pr-care/lib/live-graph";
import { formatCareDurationMs } from "@/modules/pr-care/lib/phase-duration";
import {
  CARE_AGENT_CARD_WIDTH,
  CARE_ORCH_PHASE_HANDLE,
  CARE_ORCH_TICKET_HANDLE,
  CARE_PHASE_NODE_WIDTH,
  CARE_PHASE_ORCH_HANDLE,
  careDecideUrl,
  carePrGithubUrl,
  careTicketBrowseUrl,
  type CareAgentFlowNodeData,
  type CareOrchestratorNodeData,
  type CarePhaseNodeData,
  type CarePhaseNodeKind,
  type CareTicketFlowNodeData
} from "@/modules/pr-care/lib/to-flow-elements";
import { ptBR } from "@/modules/messages/pt-BR";
import { cn } from "@/lib/utils";

function useLiveElapsedLabel(startedAt: string | undefined, active: boolean): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !startedAt) {
      return;
    }
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active, startedAt]);
  if (!active || !startedAt) {
    return null;
  }
  const started = new Date(startedAt).getTime();
  if (Number.isNaN(started)) {
    return null;
  }
  return formatCareDurationMs(Math.max(0, now - started));
}

const copy = ptBR.prCare.flow;

const AGENT_STATUS_META: Record<
  CareAgentNodeStatus,
  { Icon: LucideIcon; text: string; filament: string; border: string; handle: string }
> = {
  succeeded: {
    Icon: CheckCircle2,
    text: "text-[#2ecf78]",
    filament: "bg-[#2ecf78]",
    border: "border-[rgba(46,207,120,0.35)]",
    handle: "!bg-[#2ecf78]"
  },
  ready: {
    Icon: GitPullRequestArrow,
    text: "text-[#2ecf78]",
    filament: "bg-[#2ecf78]",
    border: "border-[rgba(46,207,120,0.45)]",
    handle: "!bg-[#2ecf78]"
  },
  failed: {
    Icon: XCircle,
    text: "text-[#e25560]",
    filament: "bg-[#e25560]",
    border: "border-[rgba(226,85,96,0.4)]",
    handle: "!bg-[#e25560]"
  },
  running: {
    Icon: Loader2,
    text: "text-[var(--brand-bright)]",
    filament: "bg-[var(--brand)]",
    border: "border-[var(--brand-border)]",
    handle: "!bg-[var(--brand)]"
  },
  queued: {
    Icon: Clock3,
    text: "text-[var(--app-text-muted)]",
    filament: "bg-[var(--app-text-muted)]",
    border: "border-[var(--app-border)]",
    handle: "!bg-[var(--app-text-muted)]"
  },
  watching: {
    Icon: Clock3,
    text: "text-[var(--app-text-muted)]",
    filament: "bg-[var(--app-text-muted)]",
    border: "border-[var(--app-border)]",
    handle: "!bg-[var(--app-text-muted)]"
  },
  merged: {
    Icon: GitMerge,
    text: "text-[#2ecf78]",
    filament: "bg-[#2ecf78]",
    border: "border-[rgba(46,207,120,0.35)]",
    handle: "!bg-[#2ecf78]"
  }
};

const PENDING_META: Record<CarePending, { Icon: LucideIcon; pill: string }> = {
  conflict: { Icon: GitMerge, pill: "status-changes" },
  ci: { Icon: Wrench, pill: "status-changes" },
  changes_requested: { Icon: FileWarning, pill: "status-changes" },
  comments: { Icon: MessageSquare, pill: "status-pending" },
  decision: { Icon: CircleHelp, pill: "status-pending" },
  remind_decision: { Icon: Bell, pill: "status-pending" },
  recheck_wait: { Icon: RefreshCw, pill: "status-pending" },
  classify: { Icon: Tags, pill: "status-none" },
  no_ft: { Icon: Hash, pill: "status-none" },
  lane: { Icon: Columns3, pill: "status-none" },
  hygiene: { Icon: UserRound, pill: "status-none" },
  manual_feedback: { Icon: MessageSquare, pill: "status-pending" },
  notify_ready: { Icon: Megaphone, pill: "status-approved" }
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

const PHASE_META: Record<
  CarePhaseNodeKind,
  { Icon: LucideIcon | typeof JiraMark; icon: string; tone: string; ringVar: string }
> = {
  collect: {
    Icon: GitBranch,
    icon: "git-branch",
    tone: "care-phase-collect",
    ringVar: "var(--care-phase-collect)"
  },
  classify: { Icon: JiraMark, icon: "jira", tone: "care-phase-jira", ringVar: "var(--care-phase-jira)" },
  lanes: { Icon: JiraMark, icon: "jira", tone: "care-phase-jira", ringVar: "var(--care-phase-jira)" },
  hygiene: {
    Icon: UserRound,
    icon: "user-round",
    tone: "care-phase-hygiene",
    ringVar: "var(--care-phase-hygiene)"
  },
  channel: {
    Icon: Megaphone,
    icon: "megaphone",
    tone: "care-phase-channel",
    ringVar: "var(--care-phase-channel)"
  },
  dm: {
    Icon: MessageSquare,
    icon: "message-square",
    tone: "care-phase-dm",
    ringVar: "var(--care-phase-dm)"
  }
};

export function CareOrchestratorNode({ data }: NodeProps & { data: CareOrchestratorNodeData }) {
  const done = data.phase === "done";
  const failed = data.phase === "failed";
  const busy = Boolean(data.busy) && !done && !failed;
  return (
    <div
      className={cn(
        "relative min-w-[180px] overflow-visible rounded-md border px-3 py-2 shadow-none",
        failed
          ? "border-[rgba(226,85,96,0.4)] bg-[rgba(226,85,96,0.1)]"
          : done
            ? "border-[rgba(46,207,120,0.35)] bg-[rgba(46,207,120,0.1)]"
            : "border-[var(--brand-border)] bg-[var(--brand-dim)]",
        busy && "care-orch-busy"
      )}
      data-testid="care-orchestrator-node"
      data-busy={busy ? "true" : "false"}
    >
      {busy ? <span className="care-orch-busy-ring" aria-hidden /> : null}
      <Handle
        type="source"
        id={CARE_ORCH_PHASE_HANDLE}
        position={Position.Top}
        className={cn(
          "!size-2 !border-0",
          failed ? "!bg-[#e25560]" : done ? "!bg-[#2ecf78]" : "!bg-[var(--brand)]"
        )}
      />
      <div className="relative flex items-center gap-1.5">
        {failed ? (
          <XCircle className="size-3.5 shrink-0 text-[#e25560]" aria-hidden />
        ) : done ? (
          <CheckCircle2 className="size-3.5 shrink-0 text-[#2ecf78]" aria-hidden />
        ) : (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--brand-bright)]" aria-hidden />
        )}
        <p
          className={cn(
            "text-xs font-medium",
            failed ? "text-[#e25560]" : done ? "text-[#2ecf78]" : "text-[var(--brand-bright)]"
          )}
        >
          {data.label}
        </p>
      </div>
      <Handle
        type="source"
        id={CARE_ORCH_TICKET_HANDLE}
        position={Position.Bottom}
        className={cn(
          "!size-2 !border-0",
          failed ? "!bg-[#e25560]" : done ? "!bg-[#2ecf78]" : "!bg-[var(--brand)]"
        )}
      />
    </div>
  );
}

export function CarePhaseNode({ data }: NodeProps & { data: CarePhaseNodeData }) {
  const meta = PHASE_META[data.kind];
  const Icon = meta.Icon;
  const active = data.state === "active";
  const completed = data.state === "completed";
  const liveLabel = useLiveElapsedLabel(data.activeStartedAt, active);
  const durationLabel =
    liveLabel ??
    (typeof data.durationMs === "number" && !active ? formatCareDurationMs(data.durationMs) : null);
  return (
    <div
      className={cn(
        "relative overflow-visible rounded-md border px-2.5 py-2 shadow-none",
        meta.tone,
        active && "care-phase-busy",
        completed && "opacity-80"
      )}
      style={
        {
          width: CARE_PHASE_NODE_WIDTH,
          ...(active ? { "--care-phase-ring": meta.ringVar } : {})
        } as CSSProperties
      }
      data-testid={`care-phase-node-${data.kind}`}
      data-icon={meta.icon}
      data-state={data.state}
      data-active={active ? "true" : "false"}
    >
      {active ? <span className="care-phase-busy-ring" aria-hidden /> : null}
      <div className="relative flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center gap-1.5">
          {completed ? (
            <CheckCircle2 className="size-3.5 shrink-0 text-[var(--care-phase-ink)]" aria-hidden />
          ) : active ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--care-phase-ink)]" aria-hidden />
          ) : (
            <Icon
              className="size-3.5 shrink-0 text-[var(--care-phase-ink)]"
              data-testid={`care-phase-icon-${meta.icon}`}
              aria-hidden
            />
          )}
          <p className="truncate text-[11px] font-medium text-[var(--care-phase-ink)]">{data.label}</p>
        </div>
        {durationLabel ? (
          <p
            className="truncate pl-5 text-[10px] tabular-nums text-[var(--care-phase-ink)] opacity-80"
            data-testid={`care-phase-duration-${data.kind}`}
          >
            {durationLabel}
          </p>
        ) : null}
      </div>
      <Handle
        type="target"
        id={CARE_PHASE_ORCH_HANDLE}
        position={Position.Bottom}
        className="!size-2 !border-0 !bg-[var(--care-phase-ink)]"
      />
    </div>
  );
}

function openExternal(event: MouseEvent | KeyboardEvent, url: string): void {
  event.preventDefault();
  event.stopPropagation();
  window.open(url, "_blank", "noopener,noreferrer");
}

export function CareTicketGroupNode({ data }: NodeProps & { data: CareTicketFlowNodeData }) {
  const href = careTicketBrowseUrl(data.ft);
  return (
    <div
      className="panel-inset relative h-full w-full px-0 py-0"
      data-testid={`care-ticket-node-${data.ft ?? "none"}`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="pointer-events-none !bg-[var(--app-text-muted)] !size-2 !border-0"
      />
      <div className="pointer-events-none flex items-start gap-2 px-3 pt-2.5">
        <Ticket className="mt-0.5 size-3.5 shrink-0 text-[var(--brand-bright)]" aria-hidden />
        <div className="min-w-0">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="nodrag nopan pointer-events-auto truncate text-xs font-semibold text-[var(--app-text)] hover:text-[var(--app-link)] hover:underline"
              aria-label={copy.openTicketAria(data.ft!)}
              data-testid={`care-ticket-link-${data.ft}`}
              onClick={(event) => openExternal(event, href)}
              onMouseDown={(event) => event.stopPropagation()}
            >
              {data.label}
            </a>
          ) : (
            <p className="truncate text-xs font-semibold text-[var(--app-text)]">{data.label}</p>
          )}
          <p className="mt-0.5 text-[11px] text-[var(--app-text-muted)]">
            {copy.ticketMeta(data.agentCount, data.prCount, data.readyCount)}
          </p>
        </div>
      </div>
    </div>
  );
}

export function CareAgentNode({ data }: NodeProps & { data: CareAgentFlowNodeData }) {
  const meta = AGENT_STATUS_META[data.status];
  const StatusIcon = meta.Icon;
  const href = carePrGithubUrl(data.repo, data.number);
  const decisionIds = data.decisionIds ?? [];
  const actionIds = data.actionIds ?? [];
  const decideHref = decisionIds.length > 0 ? careDecideUrl(data.repo, data.number, decisionIds) : null;
  const actionHref = actionIds.length > 0 ? careDecideUrl(data.repo, data.number, actionIds) : null;
  const pendingDecision = careAgentHasPendingDecision(data);
  const pendingAction = careAgentHasPendingAction(data);
  const pendingWait = careAgentHasPendingWait(data);
  const awaitingApproval = careAgentAwaitingApproval(data);
  const showSituation =
    data.status === "ready" ||
    pendingDecision ||
    pendingAction ||
    pendingWait ||
    awaitingApproval ||
    data.pending.length > 0;

  return (
    <div
      role="link"
      tabIndex={0}
      className={cn(
        "nodrag nopan relative cursor-pointer overflow-hidden rounded-md border bg-[var(--app-surface-raised)] px-3 py-2.5 hover:border-[var(--app-border-strong)]",
        meta.border
      )}
      style={{ width: CARE_AGENT_CARD_WIDTH }}
      data-testid={`care-agent-node-${data.prKey}`}
      aria-label={copy.openPrAria(data.prKey)}
      onClick={(event) => openExternal(event, href)}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          openExternal(event, href);
        }
      }}
    >
      <span className={cn("absolute inset-y-0 left-0 w-0.5", meta.filament)} aria-hidden />
      <Handle type="target" position={Position.Top} className={cn("!size-2 !border-0", meta.handle)} />

      <p
        className="truncate pl-1.5 text-xs font-semibold text-[var(--app-text)] underline-offset-2 hover:text-[var(--app-link)]"
        data-testid={`care-agent-link-${data.prKey}`}
      >
        {data.label}
      </p>

      <div className="mt-1 flex min-w-0 items-center gap-1.5 pl-1.5">
        <span className="truncate text-[11px] text-[var(--app-text-muted)]">{data.repo}</span>
        <span className="shrink-0 text-[var(--app-border-strong)]" aria-hidden>
          ·
        </span>
        <span className={cn("inline-flex shrink-0 items-center gap-1 text-[11px] font-medium", meta.text)}>
          <StatusIcon
            className={cn("size-3", data.status === "running" && "animate-spin")}
            aria-hidden
          />
          {copy.agentStatus(data.status)}
        </span>
      </div>

      {data.status === "running" ? (
        <div
          className="mt-2 ml-1.5 flex items-center gap-1.5 rounded border border-[var(--app-border)] bg-[var(--app-bg)] px-2 py-1 font-mono text-[10px] leading-snug text-[var(--app-text-muted)]"
          title={data.activity || copy.activityStarting}
          data-testid={`care-agent-activity-${data.prKey}`}
        >
          <span className="shrink-0 select-none text-[var(--brand-bright)]" aria-hidden>
            $
          </span>
          <span className="truncate">{data.activity || copy.activityStarting}</span>
        </div>
      ) : null}

      {showSituation ? (
        <div className="mt-2 flex flex-wrap gap-1 pl-1.5">
          {data.status === "ready" ? (
            <span
              className="status-pill status-approved inline-flex items-center gap-1"
              data-testid={`care-agent-badge-ready-${data.prKey}`}
            >
              <GitPullRequestArrow className="size-2.5" aria-hidden />
              {copy.readyBadge}
            </span>
          ) : null}
          {pendingDecision ? (
            <span
              className="status-pill status-pending inline-flex items-center gap-1"
              data-testid={`care-agent-badge-decision-${data.prKey}`}
            >
              <CircleHelp className="size-2.5" aria-hidden />
              {copy.pendingDecisionBadge}
            </span>
          ) : null}
          {pendingAction ? (
            <span
              className="status-pill status-pending inline-flex items-center gap-1"
              data-testid={`care-agent-badge-action-${data.prKey}`}
            >
              <Wrench className="size-2.5" aria-hidden />
              {copy.pendingActionBadge}
            </span>
          ) : null}
          {pendingWait ? (
            <span
              className="status-pill status-pending inline-flex items-center gap-1"
              data-testid={`care-agent-badge-wait-${data.prKey}`}
            >
              <Clock3 className="size-2.5" aria-hidden />
              {copy.pendingWaitBadge}
            </span>
          ) : null}
          {awaitingApproval ? (
            <span
              className="status-pill status-pending inline-flex items-center gap-1"
              data-testid={`care-agent-badge-approval-${data.prKey}`}
            >
              <UserRound className="size-2.5" aria-hidden />
              {copy.awaitingApprovalBadge}
            </span>
          ) : null}
          {data.pending
            .filter((item) => {
              if (data.status === "ready" && item === "notify_ready") {
                return false;
              }
              if (
                (pendingDecision || pendingAction || pendingWait) &&
                (item === "decision" || item === "remind_decision" || item === "recheck_wait")
              ) {
                return false;
              }
              return true;
            })
            .map((item) => {
              const pending = PENDING_META[item];
              const PendingIcon = pending.Icon;
              return (
                <span key={item} className={cn("status-pill inline-flex items-center gap-1", pending.pill)}>
                  <PendingIcon className="size-2.5" aria-hidden />
                  {copy.pending(item)}
                </span>
              );
            })}
        </div>
      ) : null}

      {decideHref || actionHref ? (
        <div className="mt-2 flex flex-wrap gap-1 pl-1.5">
          {decideHref ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="nodrag nopan h-7 px-2 text-[11px]"
              data-testid={`care-agent-decide-${data.prKey}`}
              aria-label={copy.decideAria(data.prKey)}
              onClick={(event) => openExternal(event, decideHref)}
              onMouseDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              {copy.decide}
            </Button>
          ) : null}
          {actionHref ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="nodrag nopan h-7 px-2 text-[11px]"
              data-testid={`care-agent-action-${data.prKey}`}
              aria-label={copy.actionAria(data.prKey)}
              onClick={(event) => openExternal(event, actionHref)}
              onMouseDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              {copy.action}
            </Button>
          ) : null}
        </div>
      ) : null}

      {data.summary ? (
        <p
          className="mt-2 line-clamp-1 pl-1.5 text-[10px] leading-snug text-[var(--app-text-muted)]"
          title={data.summary}
          data-testid={`care-agent-summary-${data.prKey}`}
        >
          {data.summary}
        </p>
      ) : null}
      {data.error ? (
        <p
          className="mt-2 line-clamp-1 pl-1.5 text-[10px] leading-snug text-[#e25560]"
          title={data.error}
          data-testid={`care-agent-error-${data.prKey}`}
        >
          {data.error}
        </p>
      ) : null}

      <Handle type="source" position={Position.Bottom} className={cn("!size-2 !border-0", meta.handle)} />
    </div>
  );
}

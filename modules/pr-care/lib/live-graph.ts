import {
  CARE_MERGED_DASH_MS,
  careItemKind,
  type CarePending,
  type CarePr,
  type CareRoundStatus,
  type CareState
} from "@/modules/pr-care/lib/domain";

export const CARE_ORCHESTRATOR_ID = "orchestrator";

export type CareOrchestratorPhase =
  | "collect"
  | "classify"
  | "lanes"
  | "agents"
  | "hygiene"
  | "channel"
  | "dm"
  | "done"
  | "failed";

export const CARE_ORCHESTRATOR_PHASES: readonly CareOrchestratorPhase[] = [
  "collect",
  "classify",
  "lanes",
  "agents",
  "hygiene",
  "channel",
  "dm",
  "done",
  "failed"
];

export type CareAgentNodeStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "ready"
  | "watching"
  | "merged";

/** Statuses that are not active agent work (excluded from ticket agentCount). */
export const CARE_AGENT_NON_WORK_STATUSES: ReadonlySet<CareAgentNodeStatus> = new Set([
  "ready",
  "watching",
  "merged"
]);

export type CareLiveAgentNode = {
  id: string;
  prKey: string;
  repo: string;
  number: number;
  /** Jira ticket key when known; null groups under "Sem FT" in the flowchart. */
  ft: string | null;
  pending: CarePending[];
  status: CareAgentNodeStatus;
  /** GitHub reviewDecision (`APPROVED`, `CHANGES_REQUESTED`, …); omit on merged grace cards. */
  review?: string;
  /** Open decision ids (`D1`, …) for the Decidir deep link; omit or empty when none. */
  decisionIds?: string[];
  /** Open manual-action ids for the Fazer deep link; omit or empty when none. */
  actionIds?: string[];
  /** True when at least one wait item is open. */
  hasWait?: boolean;
  /** Short live phrase of what the agent is doing while status === "running". */
  activity?: string;
  summary?: string;
  error?: string;
};

/** Pendings that mean the PR still needs mechanical work before "falta aprove". */
export const CARE_APPROVAL_BLOCKING_PENDING: ReadonlySet<CarePending> = new Set([
  "conflict",
  "ci",
  "changes_requested"
]);

/** True when the card should show "decisão pendente" (open owner decisions). */
export function careAgentHasPendingDecision(
  agent: Pick<CareLiveAgentNode, "decisionIds">
): boolean {
  return (agent.decisionIds?.length ?? 0) > 0;
}

/** True when the card should show "ação sua" (open manual items). */
export function careAgentHasPendingAction(
  agent: Pick<CareLiveAgentNode, "actionIds">
): boolean {
  return (agent.actionIds?.length ?? 0) > 0;
}

/** True when the card should show "em espera". */
export function careAgentHasPendingWait(
  agent: Pick<CareLiveAgentNode, "hasWait">
): boolean {
  return agent.hasWait === true;
}

/**
 * True when work is clear of blockers but review is not APPROVED yet
 * ("corrigida, mas falta aprove"). Skips cards that already show decisão/ação/espera.
 */
export function careAgentAwaitingApproval(
  agent: Pick<CareLiveAgentNode, "status" | "pending" | "review" | "decisionIds" | "actionIds" | "hasWait">
): boolean {
  if (agent.status === "ready" || agent.status === "merged") {
    return false;
  }
  if (agent.status === "running" || agent.status === "queued") {
    return false;
  }
  if (careAgentHasPendingDecision(agent) || careAgentHasPendingAction(agent) || careAgentHasPendingWait(agent)) {
    return false;
  }
  const review = (agent.review ?? "").toUpperCase();
  if (!review || review === "APPROVED") {
    return false;
  }
  if (agent.pending.some((item) => CARE_APPROVAL_BLOCKING_PENDING.has(item))) {
    return false;
  }
  return true;
}

export function careTicketNodeId(ft: string | null): string {
  return ft ? `ticket:${ft}` : "ticket:none";
}

export type CareLiveEdgeKind = "dispatch" | "chain";

export type CareLiveEdge = {
  id: string;
  source: string;
  target: string;
  kind: CareLiveEdgeKind;
};

export type CareLiveGraph = {
  orchestrator: { id: typeof CARE_ORCHESTRATOR_ID; phase: CareOrchestratorPhase };
  agents: CareLiveAgentNode[];
  edges: CareLiveEdge[];
  /** Closed wall-clock ms per phase (last finish for that kind). Additive; omit on stale graphs. */
  phaseDurationsMs?: Partial<Record<CareOrchestratorPhase, number>>;
  /** ISO start of the current timed phase; omit when idle/done/failed or on stale graphs. */
  phaseStartedAt?: string;
};

export type CareLiveSnapshot = {
  roundId: string | null;
  status: CareRoundStatus | null;
  graph: CareLiveGraph | null;
};

export function careAgentNodeId(prKey: string): string {
  return `agent:${prKey}`;
}

export function emptyCareLiveGraph(phase: CareOrchestratorPhase = "collect"): CareLiveGraph {
  return {
    orchestrator: { id: CARE_ORCHESTRATOR_ID, phase },
    agents: [],
    edges: []
  };
}

export function setCareLivePhase(graph: CareLiveGraph, phase: CareOrchestratorPhase): CareLiveGraph {
  return {
    ...graph,
    orchestrator: { ...graph.orchestrator, phase }
  };
}

/** Card fields for a PR that left the open set but still sits on the dash. */
export type CareMergedDashPr = {
  key: string;
  repo: string;
  number: number;
  ft: string | null;
};

function parseCarePrKey(key: string): { repo: string; number: number } | null {
  const match = /^(.+)#(\d+)$/.exec(key);
  if (!match) {
    return null;
  }
  return { repo: match[1], number: Number(match[2]) };
}

/**
 * PRs that left the open set within CARE_MERGED_DASH_MS (plus keys just closed this round).
 * Used so merge cards stay on the dash for 5 minutes.
 */
export function careRecentlyMergedForDash(
  state: CareState,
  now: Date,
  justClosed: readonly string[] = []
): CareMergedDashPr[] {
  const cutoff = now.getTime() - CARE_MERGED_DASH_MS;
  const keys = new Set<string>(justClosed);
  for (const [key, seen] of Object.entries(state.prs)) {
    if (!seen.closed || !seen.closedAt) {
      continue;
    }
    const closedAt = Date.parse(seen.closedAt);
    if (Number.isNaN(closedAt) || closedAt < cutoff) {
      continue;
    }
    keys.add(key);
  }

  const out: CareMergedDashPr[] = [];
  for (const key of keys) {
    const parsed = parseCarePrKey(key);
    if (!parsed) {
      continue;
    }
    const seen = state.prs[key];
    out.push({
      key,
      repo: parsed.repo,
      number: parsed.number,
      ft: seen?.ft ?? null
    });
  }
  return out;
}

/** Pending shown on the card: keep conflict visible while the PR is still CONFLICTING. */
function displayPending(pr: CarePr): CarePending[] {
  const pending = [...pr.pending];
  if (pr.mergeable === "CONFLICTING" && !pending.includes("conflict")) {
    pending.unshift("conflict");
  }
  return pending;
}

function toLiveAgentNode(pr: CarePr, status: CareAgentNodeStatus): CareLiveAgentNode {
  const decisionIds = pr.decisions.filter((item) => careItemKind(item) === "decision").map((item) => item.id);
  const actionIds = pr.decisions.filter((item) => careItemKind(item) === "manual").map((item) => item.id);
  const hasWait = pr.decisions.some((item) => careItemKind(item) === "wait");
  return {
    id: careAgentNodeId(pr.key),
    prKey: pr.key,
    repo: pr.repo,
    number: pr.number,
    ft: pr.ft,
    pending: displayPending(pr),
    status,
    ...(pr.review ? { review: pr.review } : {}),
    ...(decisionIds.length > 0 ? { decisionIds } : {}),
    ...(actionIds.length > 0 ? { actionIds } : {}),
    ...(hasWait ? { hasWait: true } : {})
  };
}

function toMergedAgentNode(pr: CareMergedDashPr): CareLiveAgentNode {
  return {
    id: careAgentNodeId(pr.key),
    prKey: pr.key,
    repo: pr.repo,
    number: pr.number,
    ft: pr.ft,
    pending: [],
    status: "merged"
  };
}

function pushDispatch(edges: CareLiveEdge[], prKey: string): void {
  edges.push({
    id: `dispatch:${prKey}`,
    source: CARE_ORCHESTRATOR_ID,
    target: careAgentNodeId(prKey),
    kind: "dispatch"
  });
}

/**
 * Builds agent nodes for stacked chains (queued), every other open PR (ready or watching),
 * and recently merged PRs (merged, 5 min grace). Orchestrator dispatch edges stay per PR;
 * the UI collapses them onto ticket groups.
 */
export function buildCareAgentGraph(
  graph: CareLiveGraph,
  chains: readonly (readonly CarePr[])[],
  openPrs: readonly CarePr[] = [],
  recentlyMerged: readonly CareMergedDashPr[] = []
): CareLiveGraph {
  const agents: CareLiveAgentNode[] = [];
  const edges: CareLiveEdge[] = [];
  const seen = new Set<string>();

  for (const chain of chains) {
    let previous: CarePr | null = null;
    for (const pr of chain) {
      agents.push(toLiveAgentNode(pr, "queued"));
      seen.add(pr.key);
      pushDispatch(edges, pr.key);
      if (previous) {
        edges.push({
          id: `chain:${previous.key}->${pr.key}`,
          source: careAgentNodeId(previous.key),
          target: careAgentNodeId(pr.key),
          kind: "chain"
        });
      }
      previous = pr;
    }
  }

  for (const pr of openPrs) {
    if (seen.has(pr.key)) {
      continue;
    }
    agents.push(toLiveAgentNode(pr, pr.ready ? "ready" : "watching"));
    seen.add(pr.key);
    pushDispatch(edges, pr.key);
  }

  for (const pr of recentlyMerged) {
    if (seen.has(pr.key)) {
      continue;
    }
    agents.push(toMergedAgentNode(pr));
    seen.add(pr.key);
    pushDispatch(edges, pr.key);
  }

  return {
    ...graph,
    agents,
    edges
  };
}

/**
 * Agent reported conflict resolved: drop the collect-time conflict pill and treat the PR as
 * mergeable for the rest of this round (GitHub may still lag until the next collect).
 */
export function markCareConflictResolved(pr: CarePr): void {
  pr.pending = pr.pending.filter((item) => item !== "conflict");
  if (pr.mergeable === "CONFLICTING") {
    pr.mergeable = "MERGEABLE";
  }
}

export function setCareAgentStatus(
  graph: CareLiveGraph,
  prKey: string,
  status: CareAgentNodeStatus,
  detail?: { summary?: string; error?: string; pending?: CarePending[]; activity?: string }
): CareLiveGraph {
  const id = careAgentNodeId(prKey);
  return {
    ...graph,
    agents: graph.agents.map((agent) => {
      if (agent.id !== id && agent.prKey !== prKey) {
        return agent;
      }
      return {
        ...agent,
        status,
        activity: status === "running" ? (detail?.activity ?? agent.activity) : undefined,
        summary: detail?.summary ?? agent.summary,
        error: detail?.error ?? (status === "failed" ? agent.error : undefined),
        ...(detail?.pending !== undefined ? { pending: detail.pending } : {})
      };
    })
  };
}

/** Updates the live activity phrase of a running agent without touching other fields. */
export function setCareAgentActivity(
  graph: CareLiveGraph,
  prKey: string,
  activity: string
): CareLiveGraph {
  const id = careAgentNodeId(prKey);
  return {
    ...graph,
    agents: graph.agents.map((agent) => {
      if ((agent.id !== id && agent.prKey !== prKey) || agent.status !== "running") {
        return agent;
      }
      return { ...agent, activity };
    })
  };
}

/**
 * Rebuilds open/merged membership from scratch, then keeps succeeded/failed outcomes
 * from `previous` so the done snapshot still shows what the round did.
 */
export function refreshCareAgentGraph(
  previous: CareLiveGraph,
  chains: readonly (readonly CarePr[])[],
  openPrs: readonly CarePr[],
  recentlyMerged: readonly CareMergedDashPr[] = []
): CareLiveGraph {
  const built = buildCareAgentGraph(previous, chains, openPrs, recentlyMerged);
  const prior = new Map(previous.agents.map((agent) => [agent.prKey, agent]));
  return {
    ...built,
    agents: built.agents.map((agent) => {
      const was = prior.get(agent.prKey);
      if (!was || (was.status !== "succeeded" && was.status !== "failed")) {
        return agent;
      }
      return {
        ...agent,
        status: was.status,
        summary: was.summary,
        error: was.error
      };
    })
  };
}

export function emptyCareLiveSnapshot(): CareLiveSnapshot {
  return { roundId: null, status: null, graph: null };
}

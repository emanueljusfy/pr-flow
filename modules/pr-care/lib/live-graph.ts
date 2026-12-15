import type { CarePending, CarePr, CareRoundStatus } from "@/modules/pr-care/lib/domain";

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

export type CareAgentNodeStatus = "queued" | "running" | "succeeded" | "failed";

export type CareLiveAgentNode = {
  id: string;
  prKey: string;
  repo: string;
  number: number;
  pending: CarePending[];
  status: CareAgentNodeStatus;
  summary?: string;
  error?: string;
};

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

/** Builds agent nodes (queued) plus orchestrator dispatch edges and chain edges between stacked PRs. */
export function buildCareAgentGraph(graph: CareLiveGraph, chains: readonly (readonly CarePr[])[]): CareLiveGraph {
  const agents: CareLiveAgentNode[] = [];
  const edges: CareLiveEdge[] = [];

  for (const chain of chains) {
    let previous: CarePr | null = null;
    for (const pr of chain) {
      const id = careAgentNodeId(pr.key);
      agents.push({
        id,
        prKey: pr.key,
        repo: pr.repo,
        number: pr.number,
        pending: [...pr.pending],
        status: "queued"
      });
      edges.push({
        id: `dispatch:${pr.key}`,
        source: CARE_ORCHESTRATOR_ID,
        target: id,
        kind: "dispatch"
      });
      if (previous) {
        edges.push({
          id: `chain:${previous.key}->${pr.key}`,
          source: careAgentNodeId(previous.key),
          target: id,
          kind: "chain"
        });
      }
      previous = pr;
    }
  }

  return {
    ...graph,
    agents,
    edges
  };
}

export function setCareAgentStatus(
  graph: CareLiveGraph,
  prKey: string,
  status: CareAgentNodeStatus,
  detail?: { summary?: string; error?: string }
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
        summary: detail?.summary ?? agent.summary,
        error: detail?.error ?? (status === "failed" ? agent.error : undefined)
      };
    })
  };
}

export function emptyCareLiveSnapshot(): CareLiveSnapshot {
  return { roundId: null, status: null, graph: null };
}

import type { Edge, Node } from "@xyflow/react";
import {
  CARE_ORCHESTRATOR_ID,
  type CareLiveAgentNode,
  type CareLiveGraph,
  type CareOrchestratorPhase
} from "@/modules/pr-care/lib/live-graph";

export type CareOrchestratorNodeData = { phase: CareOrchestratorPhase; label: string };
export type CareAgentFlowNodeData = CareLiveAgentNode & { label: string };

const AGENT_GAP_X = 240;
const AGENT_Y = 180;
const ORCH_Y = 24;

/** Positions the orchestrator above a row of agent nodes; edges keep their kind in `data`. */
export function careGraphToFlowElements(graph: CareLiveGraph): {
  nodes: Array<Node<CareOrchestratorNodeData | CareAgentFlowNodeData>>;
  edges: Edge[];
} {
  const width = Math.max(graph.agents.length, 1) * AGENT_GAP_X;
  const orchX = width / 2 - 90;

  const nodes: Array<Node<CareOrchestratorNodeData | CareAgentFlowNodeData>> = [
    {
      id: CARE_ORCHESTRATOR_ID,
      type: "careOrchestrator",
      position: { x: orchX, y: ORCH_Y },
      data: { phase: graph.orchestrator.phase, label: "Orquestrador" },
      draggable: false,
      selectable: false
    }
  ];

  graph.agents.forEach((agent, index) => {
    nodes.push({
      id: agent.id,
      type: "careAgent",
      position: { x: index * AGENT_GAP_X, y: AGENT_Y },
      data: { ...agent, label: agent.prKey },
      draggable: false,
      selectable: false
    });
  });

  const edges: Edge[] = graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    type: "smoothstep",
    animated: edge.kind === "dispatch",
    label: edge.kind === "chain" ? "chain" : undefined,
    data: { kind: edge.kind }
  }));

  return { nodes, edges };
}

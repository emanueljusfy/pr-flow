"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeTypes
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Surface } from "@/components/ui/surface";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  CareAgentNode,
  CareOrchestratorNode,
  CarePhaseNode,
  CareTicketGroupNode
} from "@/modules/pr-care/components/pr-care-flow-nodes";
import type { CareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import {
  careGraphToFlowElements,
  carePrGithubUrl,
  careTicketBrowseUrl,
  type CareAgentFlowNodeData,
  type CareOrchestratorNodeData,
  type CarePhaseNodeData,
  type CareTicketFlowNodeData
} from "@/modules/pr-care/lib/to-flow-elements";

type CareFlowNode = Node<
  CareOrchestratorNodeData | CarePhaseNodeData | CareAgentFlowNodeData | CareTicketFlowNodeData
>;

const copy = ptBR.prCare.flow;

const nodeTypes: NodeTypes = {
  careOrchestrator: CareOrchestratorNode,
  carePhase: CarePhaseNode,
  careTicket: CareTicketGroupNode,
  careAgent: CareAgentNode
};

function applySnapshot(
  snapshot: CareLiveSnapshot,
  setNodes: (nodes: CareFlowNode[]) => void,
  setEdges: (edges: Edge[]) => void
): void {
  if (!snapshot.graph) {
    setNodes([]);
    setEdges([]);
    return;
  }
  const { nodes, edges } = careGraphToFlowElements(snapshot.graph, {
    busy: snapshot.status === "running"
  });
  setNodes(nodes);
  setEdges(edges);
}

function PrCareAgentFlowCanvas() {
  const [snapshot, setSnapshot] = useState<CareLiveSnapshot | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<CareFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const ingest = useCallback(
    (next: CareLiveSnapshot) => {
      setSnapshot(next);
      setLoadError(false);
      applySnapshot(next, setNodes, setEdges);
    },
    [setNodes, setEdges]
  );

  const fetchLive = useCallback(async () => {
    try {
      const response = await fetch("/api/prs/care/live", { cache: "no-store" });
      if (!response.ok) {
        setLoadError(true);
        return;
      }
      ingest((await response.json()) as CareLiveSnapshot);
    } catch {
      setLoadError(true);
    }
  }, [ingest]);

  useEffect(() => {
    void fetchLive();
  }, [fetchLive]);

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;
    let retryTimer: number | undefined;

    const connect = () => {
      if (cancelled) {
        return;
      }
      source?.close();
      source = new EventSource("/api/prs/care/events");
      source.addEventListener("ready", (event) => {
        try {
          ingest(JSON.parse((event as MessageEvent).data) as CareLiveSnapshot);
        } catch {
          void fetchLive();
        }
      });
      source.addEventListener("graph", (event) => {
        try {
          ingest(JSON.parse((event as MessageEvent).data) as CareLiveSnapshot);
        } catch {
          // keep last good snapshot
        }
      });
      source.onerror = () => {
        source?.close();
        source = null;
        // Re-fetch snapshot then reconnect so we never invent nodes.
        void fetchLive().finally(() => {
          if (!cancelled) {
            retryTimer = window.setTimeout(connect, 1_500);
          }
        });
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (retryTimer) {
        window.clearTimeout(retryTimer);
      }
      source?.close();
    };
  }, [fetchLive, ingest]);

  const empty = !snapshot?.graph;
  const live = snapshot?.status === "running";

  const statusLabel = useMemo(() => {
    if (loadError) {
      return copy.loadError;
    }
    if (empty) {
      return copy.empty;
    }
    return live ? copy.live : copy.frozen;
  }, [empty, live, loadError]);

  return (
    <Surface className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3">
      <div className="flex shrink-0 items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-[var(--app-text)]">{copy.title}</h2>
        <p className="text-xs text-[var(--app-text-muted)]" data-testid="pr-care-flow-status">
          {statusLabel}
        </p>
      </div>
      {empty ? (
        <p className="flex min-h-0 flex-1 items-center justify-center text-sm text-[var(--app-text-muted)]" data-testid="pr-care-flow-empty">
          {copy.empty}
        </p>
      ) : (
        <div
          className="min-h-0 w-full flex-1 overflow-hidden rounded-md border border-[var(--app-border)]"
          data-testid="pr-care-flow-canvas"
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_, node) => {
              if (node.type === "careAgent") {
                const agent = node.data as CareAgentFlowNodeData;
                window.open(carePrGithubUrl(agent.repo, agent.number), "_blank", "noopener,noreferrer");
                return;
              }
              if (node.type === "careTicket") {
                const ticket = node.data as CareTicketFlowNodeData;
                const href = careTicketBrowseUrl(ticket.ft);
                if (href) {
                  window.open(href, "_blank", "noopener,noreferrer");
                }
              }
            }}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.16, maxZoom: 1.05 }}
            proOptions={{ hideAttribution: true }}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            minZoom={0.25}
            maxZoom={1.5}
          >
            <Background gap={16} size={1} color="var(--app-border)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      )}
    </Surface>
  );
}

export function PrCareAgentFlow() {
  return (
    <ReactFlowProvider>
      <PrCareAgentFlowCanvas />
    </ReactFlowProvider>
  );
}

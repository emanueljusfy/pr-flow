"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeTypes
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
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

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void>;
};

const copy = ptBR.prCare.flow;
const FIT_VIEW_OPTIONS = { padding: 0.16, maxZoom: 1.05 } as const;

const nodeTypes: NodeTypes = {
  careOrchestrator: CareOrchestratorNode,
  carePhase: CarePhaseNode,
  careTicket: CareTicketGroupNode,
  careAgent: CareAgentNode
};

function getFullscreenElement(): Element | null {
  const doc = document as FullscreenDocument;
  return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

async function requestElementFullscreen(element: FullscreenElement): Promise<void> {
  if (typeof element.requestFullscreen === "function") {
    await element.requestFullscreen();
    return;
  }
  if (typeof element.webkitRequestFullscreen === "function") {
    await element.webkitRequestFullscreen();
  }
}

async function exitDocumentFullscreen(): Promise<void> {
  const doc = document as FullscreenDocument;
  if (typeof document.exitFullscreen === "function" && document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }
  if (typeof doc.webkitExitFullscreen === "function" && doc.webkitFullscreenElement) {
    await doc.webkitExitFullscreen();
  }
}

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
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<CareLiveSnapshot | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<CareFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const { fitView } = useReactFlow();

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

  useEffect(() => {
    const syncFullscreen = () => {
      const active = getFullscreenElement();
      setFullscreen(active != null && active === surfaceRef.current);
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    document.addEventListener("webkitfullscreenchange", syncFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      document.removeEventListener("webkitfullscreenchange", syncFullscreen);
    };
  }, []);

  const empty = !snapshot?.graph;
  const live = snapshot?.status === "running";

  useEffect(() => {
    if (empty) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      void fitView(FIT_VIEW_OPTIONS);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fullscreen, empty, fitView]);

  const toggleFullscreen = useCallback(async () => {
    const element = surfaceRef.current as FullscreenElement | null;
    if (!element) {
      return;
    }
    try {
      if (getFullscreenElement() === element) {
        await exitDocumentFullscreen();
        return;
      }
      await requestElementFullscreen(element);
    } catch {
      // User denial or unsupported browser — keep current layout.
    }
  }, []);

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
    <div
      ref={surfaceRef}
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden",
        "fullscreen:h-dvh fullscreen:w-full fullscreen:bg-[var(--app-surface-raised)]"
      )}
      data-testid="pr-care-flow-surface"
      data-fullscreen={fullscreen ? "true" : "false"}
    >
      <Surface
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3",
          "[:fullscreen_&]:h-full [:fullscreen_&]:rounded-none [:fullscreen_&]:border-0"
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-[var(--app-text)]">{copy.title}</h2>
          <div className="flex items-center gap-2">
            <p className="text-xs text-[var(--app-text-muted)]" data-testid="pr-care-flow-status">
              {statusLabel}
            </p>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={fullscreen ? copy.fullscreenExit : copy.fullscreenEnter}
              aria-pressed={fullscreen}
              data-testid="pr-care-flow-fullscreen"
              onClick={() => void toggleFullscreen()}
            >
              {fullscreen ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
            </Button>
          </div>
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
              fitViewOptions={FIT_VIEW_OPTIONS}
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
    </div>
  );
}

export function PrCareAgentFlow() {
  return (
    <ReactFlowProvider>
      <PrCareAgentFlowCanvas />
    </ReactFlowProvider>
  );
}

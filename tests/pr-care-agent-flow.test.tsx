import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCareLiveGraph, setCareLivePhase, type CareLiveSnapshot } from "@/modules/pr-care/lib/live-graph";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@xyflow/react", async () => {
  const React = await import("react");
  return {
    ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children,
    ReactFlow: ({ nodes }: { nodes: Array<{ id: string; data: Record<string, unknown> }> }) => (
      <div data-testid="rf-nodes">
        {nodes.map((node) => (
          <div key={node.id} data-testid={`rf-node-${node.id}`}>
            {String(node.data.label ?? node.id)}
            {node.data.phase ? ` · ${String(node.data.phase)}` : ""}
          </div>
        ))}
      </div>
    ),
    Background: () => null,
    Controls: () => null,
    useNodesState: (initial: unknown[]) => React.useState(initial),
    useEdgesState: (initial: unknown[]) => React.useState(initial),
    useReactFlow: () => ({ fitView: vi.fn() }),
    Handle: () => null,
    Position: { Top: "top", Bottom: "bottom" }
  };
});

vi.mock("@xyflow/react/dist/style.css", () => ({}));

import { PrCareAgentFlow } from "@/modules/pr-care/components/pr-care-agent-flow";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  private listeners = new Map<string, Set<(event: { data: string }) => void>>();
  closed = false;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: { data: string }) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data: unknown = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: JSON.stringify(data) });
    }
  }

  static get current(): FakeEventSource {
    return FakeEventSource.instances.filter((source) => !source.closed).at(-1)!;
  }

  static reset() {
    FakeEventSource.instances = [];
  }
}

const copy = ptBR.prCare.flow;

function snapshot(partial: Partial<CareLiveSnapshot> = {}): CareLiveSnapshot {
  return {
    roundId: "r1",
    status: "succeeded",
    graph: setCareLivePhase(emptyCareLiveGraph("done"), "done"),
    ...partial
  };
}

describe("PrCareAgentFlow empty and frozen", () => {
  beforeEach(() => {
    FakeEventSource.reset();
    vi.stubGlobal("EventSource", FakeEventSource);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows empty copy when never had a graph", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ roundId: null, status: null, graph: null }), { status: 200 }))
    );
    render(<PrCareAgentFlow />);
    await waitFor(() => expect(screen.getByTestId("pr-care-flow-empty")).toHaveTextContent(copy.empty));
    FakeEventSource.current.emit("ready", { roundId: null, status: null, graph: null });
    expect(screen.getByTestId("pr-care-flow-empty")).toHaveTextContent(copy.empty);
  });

  it("shows frozen last graph when idle with graph", async () => {
    const frozen = snapshot({ status: "succeeded" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(frozen), { status: 200 })));
    render(<PrCareAgentFlow />);
    await waitFor(() => expect(screen.getByTestId("pr-care-flow-canvas")).toBeInTheDocument());
    expect(screen.getByTestId("pr-care-flow-status")).toHaveTextContent(copy.frozen);
    expect(screen.getByText(/Orquestrador/)).toBeInTheDocument();
  });

  it("toggles browser fullscreen on the flow surface", async () => {
    let active: Element | null = null;
    const requestFullscreen = vi.fn(async () => {
      active = screen.getByTestId("pr-care-flow-surface");
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    const exitFullscreen = vi.fn(async () => {
      active = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
      configurable: true,
      writable: true,
      value: requestFullscreen
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      writable: true,
      value: exitFullscreen
    });
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => active
    });

    const frozen = snapshot({ status: "succeeded" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(frozen), { status: 200 })));
    render(<PrCareAgentFlow />);
    await waitFor(() => expect(screen.getByTestId("pr-care-flow-canvas")).toBeInTheDocument());

    const surface = screen.getByTestId("pr-care-flow-surface");
    const toggle = screen.getByTestId("pr-care-flow-fullscreen");
    expect(surface).toHaveAttribute("data-fullscreen", "false");
    expect(toggle).toHaveAttribute("aria-label", copy.fullscreenEnter);

    fireEvent.click(toggle);
    await waitFor(() => expect(surface).toHaveAttribute("data-fullscreen", "true"));
    expect(requestFullscreen).toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-label", copy.fullscreenExit);
    expect(toggle).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(toggle);
    await waitFor(() => expect(surface).toHaveAttribute("data-fullscreen", "false"));
    expect(exitFullscreen).toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-pressed", "false");
  });
});

describe("PrCareAgentFlow reconnect", () => {
  beforeEach(() => {
    FakeEventSource.reset();
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("refetches snapshot after SSE drop without inventing nodes", async () => {
    const firstGraph = setCareLivePhase(emptyCareLiveGraph("agents"), "agents");
    firstGraph.agents = [
      {
        id: "agent:repo#1",
        prKey: "repo#1",
        repo: "repo",
        number: 1,
        ft: "FT-1",
        pending: ["ci"],
        status: "running"
      }
    ];
    const afterGraph = setCareLivePhase(emptyCareLiveGraph("hygiene"), "hygiene");
    afterGraph.agents = [
      {
        id: "agent:repo#1",
        prKey: "repo#1",
        repo: "repo",
        number: 1,
        ft: "FT-1",
        pending: ["ci"],
        status: "succeeded",
        summary: "ok"
      }
    ];
    const first = snapshot({ status: "running", graph: firstGraph });
    const afterDrop = snapshot({ status: "running", graph: afterGraph });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(first), { status: 200 }))
      .mockResolvedValue(new Response(JSON.stringify(afterDrop), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<PrCareAgentFlow />);
    await waitFor(() => expect(screen.getByTestId("rf-node-agent:repo#1")).toBeInTheDocument());
    expect(screen.getByTestId("pr-care-flow-status")).toHaveTextContent(copy.live);

    const firstSource = FakeEventSource.current;
    firstSource.onerror?.();

    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.getByText(/hygiene/)).toBeInTheDocument());
    expect(screen.getByTestId("rf-node-orchestrator")).toBeInTheDocument();
    expect(screen.getByTestId("rf-node-phase:hygiene")).toBeInTheDocument();
    expect(screen.getByTestId("rf-node-ticket:FT-1")).toBeInTheDocument();
    expect(screen.getByTestId("rf-node-agent:repo#1")).toBeInTheDocument();
    expect(screen.queryByTestId("rf-node-agent:invented")).not.toBeInTheDocument();
    // orch + 6 phase nodes + ticket + agent
    expect(screen.getAllByTestId(/^rf-node-/)).toHaveLength(9);
  });
});

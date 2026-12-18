import { describe, expect, it } from "vitest";
import {
  CARE_ORCHESTRATOR_ID,
  careTicketNodeId,
  emptyCareLiveGraph,
  setCareLivePhase,
  type CareLiveGraph,
  type CareOrchestratorPhase
} from "@/modules/pr-care/lib/live-graph";
import {
  CARE_AGENT_CARD_WIDTH,
  CARE_AGENT_CARD_GAP,
  CARE_AGENT_CARD_GAP_Y,
  CARE_AGENT_CARD_MIN_HEIGHT,
  CARE_AGENT_COLS,
  CARE_LAYOUT_MAX_ROW_WIDTH,
  CARE_PHASE_NODE_GAP,
  CARE_PHASE_NODE_KINDS,
  CARE_PHASE_NODE_WIDTH,
  CARE_TICKET_GAP_Y,
  CARE_TICKET_PAD_BOTTOM,
  CARE_TICKET_PAD_TOP,
  CARE_TICKET_PAD_X,
  careAgentCardHeight,
  careGraphToFlowElements,
  carePhaseNodeId,
  carePrGithubUrl,
  careTicketBrowseUrl,
  careTicketGroupHeight,
  careTicketGroupWidth,
  packTicketRows,
  type CarePhaseNodeData
} from "@/modules/pr-care/lib/to-flow-elements";
import { ptBR } from "@/modules/messages/pt-BR";

function graphWithAgents(
  agents: Array<{
    prKey: string;
    ft: string | null;
    status?: "queued" | "running" | "succeeded" | "failed" | "ready" | "watching" | "merged";
    chainedFrom?: string;
  }>
): CareLiveGraph {
  const graph = emptyCareLiveGraph("agents");
  graph.agents = agents.map((agent, index) => ({
    id: `agent:${agent.prKey}`,
    prKey: agent.prKey,
    repo: agent.prKey.split("#")[0]!,
    number: index + 1,
    ft: agent.ft,
    pending: agent.status === "ready" ? ["notify_ready"] : ["conflict"],
    status: agent.status ?? "succeeded",
    summary: "x".repeat(40 + index * 20)
  }));
  graph.edges = [
    ...agents.map((agent) => ({
      id: `dispatch:${agent.prKey}`,
      source: CARE_ORCHESTRATOR_ID,
      target: `agent:${agent.prKey}`,
      kind: "dispatch" as const
    })),
    ...agents
      .filter((agent) => agent.chainedFrom)
      .map((agent) => ({
        id: `chain:${agent.chainedFrom}->${agent.prKey}`,
        source: `agent:${agent.chainedFrom}`,
        target: `agent:${agent.prKey}`,
        kind: "chain" as const
      }))
  ];
  return graph;
}

describe("careGraphToFlowElements orchestrator busy flag", () => {
  it("marks orchestrator busy only when options.busy is true", () => {
    const idle = careGraphToFlowElements(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]));
    expect(idle.nodes.find((node) => node.id === CARE_ORCHESTRATOR_ID)?.data).toMatchObject({
      busy: false
    });
    const live = careGraphToFlowElements(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), {
      busy: true
    });
    expect(live.nodes.find((node) => node.id === CARE_ORCHESTRATOR_ID)?.data).toMatchObject({
      busy: true
    });
  });
});

describe("careGraphToFlowElements ticket groups", () => {
  it("nests same-ticket PRs under one ticket parent with even card spacing", () => {
    const { nodes, edges } = careGraphToFlowElements(
      graphWithAgents([
        { prKey: "front#1", ft: "FT-100" },
        { prKey: "back#2", ft: "FT-100", chainedFrom: "front#1" },
        { prKey: "solo#3", ft: "FT-200" }
      ])
    );

    const tickets = nodes.filter((node) => node.type === "careTicket");
    const agents = nodes.filter((node) => node.type === "careAgent");
    expect(tickets).toHaveLength(2);
    expect(agents).toHaveLength(3);

    const ft100 = tickets.find((node) => node.id === careTicketNodeId("FT-100"));
    expect(ft100?.data).toMatchObject({
      ft: "FT-100",
      label: "FT-100",
      agentCount: 1,
      prCount: 2
    });
    expect(ft100?.style).toMatchObject({ width: careTicketGroupWidth(2) });

    const children = agents.filter((node) => node.parentId === careTicketNodeId("FT-100"));
    expect(children).toHaveLength(2);
    expect(children[1]!.position.x - children[0]!.position.x).toBe(
      CARE_AGENT_CARD_WIDTH + CARE_AGENT_CARD_GAP
    );
    expect(children[0]!.position.x).toBe(CARE_TICKET_PAD_X);

    const dispatch = edges.filter((edge) => edge.data?.kind === "dispatch");
    expect(dispatch).toHaveLength(2);
    expect(dispatch).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: CARE_ORCHESTRATOR_ID,
          target: careTicketNodeId("FT-100")
        }),
        expect.objectContaining({
          source: CARE_ORCHESTRATOR_ID,
          target: careTicketNodeId("FT-200")
        })
      ])
    );

    expect(edges.filter((edge) => edge.data?.kind === "chain")).toEqual([
      expect.objectContaining({
        source: "agent:front#1",
        target: "agent:back#2",
        label: "pilha"
      })
    ]);
  });

  it("puts agents without ft under Sem FT", () => {
    const { nodes } = careGraphToFlowElements(
      graphWithAgents([
        { prKey: "repo#1", ft: null },
        { prKey: "repo#2", ft: null }
      ])
    );
    const ticket = nodes.find((node) => node.type === "careTicket");
    expect(ticket?.id).toBe(careTicketNodeId(null));
    expect(ticket?.data).toMatchObject({
      label: ptBR.prCare.flow.ticketNoFt,
      agentCount: 2,
      prCount: 2
    });
  });

  it("counts ready PRs separately on the ticket meta", () => {
    const { nodes } = careGraphToFlowElements(
      graphWithAgents([
        { prKey: "work#1", ft: "FT-9" },
        { prKey: "ready#2", ft: "FT-9", status: "ready" }
      ])
    );
    const ticket = nodes.find((node) => node.id === careTicketNodeId("FT-9"));
    expect(ticket?.data).toMatchObject({
      agentCount: 1,
      readyCount: 1,
      prCount: 2
    });
  });

  it("wraps agents inside a ticket into columns then rows", () => {
    const agents = Array.from({ length: CARE_AGENT_COLS + 1 }, (_, index) => ({
      prKey: `repo#${index + 1}`,
      ft: "FT-WRAP"
    }));
    const { nodes } = careGraphToFlowElements(graphWithAgents(agents));
    const ticket = nodes.find((node) => node.id === careTicketNodeId("FT-WRAP"));
    const children = nodes.filter((node) => node.parentId === careTicketNodeId("FT-WRAP"));

    expect(ticket?.style).toMatchObject({
      width: careTicketGroupWidth(CARE_AGENT_COLS + 1),
      height: careTicketGroupHeight(CARE_AGENT_COLS + 1),
      pointerEvents: "none"
    });
    expect(children).toHaveLength(CARE_AGENT_COLS + 1);
    expect(children[0]!.style).toMatchObject({ pointerEvents: "all" });
    expect(children[CARE_AGENT_COLS]!.position).toEqual({
      x: CARE_TICKET_PAD_X,
      y: CARE_TICKET_PAD_TOP + CARE_AGENT_CARD_MIN_HEIGHT + CARE_AGENT_CARD_GAP_Y
    });
  });

  it("stacks ticket groups onto multiple rows past the soft wrap width", () => {
    const agents = Array.from({ length: 8 }, (_, index) => ({
      prKey: `solo#${index + 1}`,
      ft: `FT-${index + 1}`
    }));
    const { nodes } = careGraphToFlowElements(graphWithAgents(agents));
    const tickets = nodes.filter((node) => node.type === "careTicket");
    const ys = [...new Set(tickets.map((node) => node.position.y))].sort((a, b) => a - b);

    expect(tickets).toHaveLength(8);
    expect(ys.length).toBeGreaterThan(1);
    expect(ys[1]! - ys[0]!).toBe(careTicketGroupHeight(1) + CARE_TICKET_GAP_Y);
  });

  it("grows ticket group height for tall agent cards and never clamps children onto the header", () => {
    const graph = emptyCareLiveGraph("agents");
    graph.agents = [
      {
        id: "agent:jusfy-lawsuit#677",
        prKey: "jusfy-lawsuit#677",
        repo: "jusfy-lawsuit",
        number: 677,
        ft: "FT-677",
        pending: ["comments"],
        decisionIds: ["D1"],
        actionIds: ["D2"],
        hasWait: true,
        status: "succeeded",
        summary: "D9 já estava aplicado em d1e30a5c..."
      }
    ];
    const { nodes } = careGraphToFlowElements(graph);
    const ticket = nodes.find((node) => node.id === careTicketNodeId("FT-677"))!;
    const child = nodes.find((node) => node.id === "agent:jusfy-lawsuit#677")!;
    const expectedCardHeight = careAgentCardHeight(graph.agents[0]!);

    expect(expectedCardHeight).toBeGreaterThan(CARE_AGENT_CARD_MIN_HEIGHT);
    expect(ticket.style?.height).toBe(
      CARE_TICKET_PAD_TOP + expectedCardHeight + CARE_TICKET_PAD_BOTTOM
    );
    expect(child.position.y).toBe(CARE_TICKET_PAD_TOP);
    expect(child.extent).toBeUndefined();
  });

  it("offsets the second row of agents below a tall first row", () => {
    const graph = emptyCareLiveGraph("agents");
    graph.agents = Array.from({ length: CARE_AGENT_COLS + 1 }, (_, index) => ({
      id: `agent:repo#${index + 1}`,
      prKey: `repo#${index + 1}`,
      repo: "repo",
      number: index + 1,
      ft: "FT-TALL",
      pending: index === 0 ? ["comments"] : ["conflict"],
      ...(index === 0 ? { decisionIds: ["D1"], actionIds: ["D2"], hasWait: true } : {}),
      status: "succeeded",
      summary: "resumo"
    }));
    const { nodes } = careGraphToFlowElements(graph);
    const children = nodes.filter((node) => node.parentId === careTicketNodeId("FT-TALL"));
    const firstRowHeight = careAgentCardHeight(graph.agents[0]!);

    expect(firstRowHeight).toBeGreaterThan(CARE_AGENT_CARD_MIN_HEIGHT);
    expect(children[CARE_AGENT_COLS]!.position.y).toBe(
      CARE_TICKET_PAD_TOP + firstRowHeight + CARE_AGENT_CARD_GAP_Y
    );
  });
});

describe("packTicketRows", () => {
  it("wraps when the next ticket would exceed the max row width", () => {
    const width = careTicketGroupWidth(1);
    const height = careTicketGroupHeight(1);
    const tickets = Array.from({ length: 6 }, (_, index) => ({
      id: `t${index}`,
      width,
      height
    }));
    const rows = packTicketRows(tickets, CARE_LAYOUT_MAX_ROW_WIDTH);

    expect(rows.length).toBeGreaterThan(1);
    expect(rows[0]!.every((ticket) => ticket.y === rows[0]![0]!.y)).toBe(true);
    expect(rows[1]![0]!.y).toBe(rows[0]![0]!.y + height + CARE_TICKET_GAP_Y);
  });
});

describe("care card external URLs", () => {
  it("builds the GitHub PR URL under jusfy", () => {
    expect(carePrGithubUrl("just-front", 230)).toBe("https://github.com/jusfy/just-front/pull/230");
  });

  it("builds the Jira browse URL for an FT and skips Sem FT", () => {
    expect(careTicketBrowseUrl("FT-3866")).toBe("https://jusfy.atlassian.net/browse/FT-3866");
    expect(careTicketBrowseUrl(null)).toBeNull();
    expect(careTicketBrowseUrl("")).toBeNull();
  });
});

describe("careGraphToFlowElements phase nodes", () => {
  it("renders six phase nodes edged only to orchestrator", () => {
    const { nodes, edges } = careGraphToFlowElements(
      graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]),
      { busy: true }
    );
    const phases = nodes.filter((node) => node.type === "carePhase");
    expect(phases.map((node) => node.id)).toEqual(CARE_PHASE_NODE_KINDS.map((kind) => carePhaseNodeId(kind)));
    const phaseEdges = edges.filter((edge) => edge.data?.kind === "phase");
    expect(phaseEdges).toHaveLength(6);
    expect(phaseEdges.every((edge) => edge.source === CARE_ORCHESTRATOR_ID)).toBe(true);
    expect(phaseEdges.map((edge) => edge.target)).toEqual(
      CARE_PHASE_NODE_KINDS.map((kind) => carePhaseNodeId(kind))
    );
    expect(phaseEdges.every((edge) => !String(edge.target).startsWith("phase:") || edge.source === CARE_ORCHESTRATOR_ID)).toBe(
      true
    );
    expect(edges.some((edge) => String(edge.source).startsWith("phase:") && String(edge.target).startsWith("phase:"))).toBe(
      false
    );
  });

  it("fans phase nodes above orchestrator, tickets below", () => {
    const { nodes, edges } = careGraphToFlowElements(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]));
    const orch = nodes.find((node) => node.id === CARE_ORCHESTRATOR_ID)!;
    const phases = CARE_PHASE_NODE_KINDS.map(
      (kind) => nodes.find((node) => node.id === carePhaseNodeId(kind))!
    );
    const tickets = nodes.filter((node) => node.type === "careTicket");

    expect(phases.every((node) => node.position.y < orch.position.y)).toBe(true);
    expect(phases.every((node) => node.position.y === phases[0]!.position.y)).toBe(true);
    for (let index = 1; index < phases.length; index += 1) {
      expect(phases[index]!.position.x - phases[index - 1]!.position.x).toBe(
        CARE_PHASE_NODE_WIDTH + CARE_PHASE_NODE_GAP
      );
    }
    expect(phases.map((node) => (node.data as CarePhaseNodeData).kind)).toEqual([...CARE_PHASE_NODE_KINDS]);
    expect(tickets.every((ticket) => ticket.position.y > orch.position.y)).toBe(true);

    const phaseEdges = edges.filter((edge) => edge.data?.kind === "phase");
    expect(phaseEdges.every((edge) => edge.sourceHandle === "phases" && edge.targetHandle === "orch")).toBe(
      true
    );
    const dispatchEdges = edges.filter((edge) => edge.data?.kind === "dispatch");
    expect(dispatchEdges.every((edge) => edge.sourceHandle === "tickets")).toBe(true);
    expect(dispatchEdges.every((edge) => edge.animated !== true)).toBe(true);
  });

  it("animates dispatch edges only while the round is busy", () => {
    const graph = graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]);
    const idle = careGraphToFlowElements(graph).edges.filter((edge) => edge.data?.kind === "dispatch");
    const live = careGraphToFlowElements(graph, { busy: true }).edges.filter(
      (edge) => edge.data?.kind === "dispatch"
    );
    expect(idle.every((edge) => edge.animated !== true)).toBe(true);
    expect(live.every((edge) => edge.animated === true)).toBe(true);
  });

  it("marks only the current phase node active when busy", () => {
    for (const phase of CARE_PHASE_NODE_KINDS) {
      const graph = setCareLivePhase(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), phase);
      const { nodes } = careGraphToFlowElements(graph, { busy: true });
      const phases = nodes.filter((node) => node.type === "carePhase");
      const active = phases.filter((node) => (node.data as CarePhaseNodeData).state === "active");
      expect(active).toHaveLength(1);
      expect((active[0]!.data as CarePhaseNodeData).kind).toBe(phase);
    }
  });

  it("marks no phase node active for agents done or failed", () => {
    for (const phase of ["agents", "done", "failed"] as CareOrchestratorPhase[]) {
      const graph = setCareLivePhase(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), phase);
      const { nodes } = careGraphToFlowElements(graph, { busy: phase === "agents" });
      const phases = nodes.filter((node) => node.type === "carePhase");
      expect(phases.every((node) => (node.data as CarePhaseNodeData).state !== "active")).toBe(true);
    }
  });

  it("marks earlier phase nodes completed when phase advances", () => {
    const graph = setCareLivePhase(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), "hygiene");
    const { nodes } = careGraphToFlowElements(graph, { busy: true });
    const byKind = Object.fromEntries(
      nodes
        .filter((node) => node.type === "carePhase")
        .map((node) => {
          const data = node.data as CarePhaseNodeData;
          return [data.kind, data.state];
        })
    );
    expect(byKind).toMatchObject({
      collect: "completed",
      classify: "completed",
      lanes: "completed",
      hygiene: "active",
      channel: "idle",
      dm: "idle"
    });

    const doneGraph = setCareLivePhase(graph, "done");
    const doneNodes = careGraphToFlowElements(doneGraph, { busy: false }).nodes.filter(
      (node) => node.type === "carePhase"
    );
    expect(doneNodes.every((node) => (node.data as CarePhaseNodeData).state === "completed")).toBe(true);
  });

  it("keeps six phase nodes when frozen", () => {
    const graph = setCareLivePhase(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), "done");
    const { nodes } = careGraphToFlowElements(graph, { busy: false });
    expect(nodes.filter((node) => node.type === "carePhase")).toHaveLength(6);
  });

  it("puts phase label on phase node not as orch title", () => {
    const graph = setCareLivePhase(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), "collect");
    const { nodes } = careGraphToFlowElements(graph, { busy: true });
    const orch = nodes.find((node) => node.id === CARE_ORCHESTRATOR_ID)!;
    expect(orch.data).toMatchObject({ label: "Orquestrador" });
    const collect = nodes.find((node) => node.id === carePhaseNodeId("collect"))!;
    expect((collect.data as CarePhaseNodeData).label).toBe(ptBR.prCare.flow.phase("collect"));
  });

  it("stamps phase durationMs and activeStartedAt from the live graph", () => {
    const startedAt = "2026-12-16T12:00:00.000Z";
    const graph = {
      ...setCareLivePhase(graphWithAgents([{ prKey: "repo#1", ft: "FT-1" }]), "classify"),
      phaseDurationsMs: { collect: 12_000, classify: 99_000 },
      phaseStartedAt: startedAt
    };
    const { nodes } = careGraphToFlowElements(graph, { busy: true });
    const collect = nodes.find((node) => node.id === carePhaseNodeId("collect"))!.data as CarePhaseNodeData;
    const classify = nodes.find((node) => node.id === carePhaseNodeId("classify"))!.data as CarePhaseNodeData;
    const lanes = nodes.find((node) => node.id === carePhaseNodeId("lanes"))!.data as CarePhaseNodeData;
    expect(collect).toMatchObject({ state: "completed", durationMs: 12_000 });
    expect(collect.activeStartedAt).toBeUndefined();
    expect(classify).toMatchObject({ state: "active", durationMs: 99_000, activeStartedAt: startedAt });
    expect(lanes.durationMs).toBeUndefined();
    expect(lanes.activeStartedAt).toBeUndefined();
  });
});

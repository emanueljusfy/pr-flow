import type { Edge, Node } from "@xyflow/react";
import { getJiraBrowseUrl } from "@/modules/jira-issue-key";
import { ptBR } from "@/modules/messages/pt-BR";
import { CARE_ORG } from "@/modules/pr-care/lib/domain";
import {
  CARE_AGENT_NON_WORK_STATUSES,
  CARE_ORCHESTRATOR_ID,
  careAgentAwaitingApproval,
  careAgentHasPendingAction,
  careAgentHasPendingDecision,
  careAgentHasPendingWait,
  careTicketNodeId,
  type CareLiveAgentNode,
  type CareLiveGraph,
  type CareOrchestratorPhase
} from "@/modules/pr-care/lib/live-graph";

/** GitHub PR URL for a care agent card (org is always jusfy). */
export function carePrGithubUrl(repo: string, number: number): string {
  return `https://github.com/${CARE_ORG}/${repo}/pull/${number}`;
}

/** Jira browse URL for a ticket group; null when there is no FT. */
export function careTicketBrowseUrl(ft: string | null | undefined): string | null {
  if (!ft || !ft.trim()) {
    return null;
  }
  return getJiraBrowseUrl(ft.trim());
}

export type CareOrchestratorNodeData = {
  phase: CareOrchestratorPhase;
  label: string;
  /** True while the live round is running — drives orch busy ring and live edge crawl. */
  busy?: boolean;
};

/** Operational phases that get their own canvas node (agents WIP stays on PR cards). */
export const CARE_PHASE_NODE_KINDS = [
  "collect",
  "classify",
  "lanes",
  "hygiene",
  "channel",
  "dm"
] as const;

export type CarePhaseNodeKind = (typeof CARE_PHASE_NODE_KINDS)[number];
export type CarePhaseNodeState = "idle" | "active" | "completed";

export type CarePhaseNodeData = {
  kind: CarePhaseNodeKind;
  label: string;
  state: CarePhaseNodeState;
  /** Last closed duration for this kind (ms); omit when unknown. */
  durationMs?: number;
  /** ISO start when this node is active; drives the live counter. */
  activeStartedAt?: string;
};

export type CareAgentFlowNodeData = CareLiveAgentNode & { label: string };
export type CareTicketFlowNodeData = {
  ft: string | null;
  label: string;
  agentCount: number;
  readyCount: number;
  prCount: number;
};

/** Fixed card width + gutter so agent nodes stay evenly spaced inside a ticket group. */
export const CARE_AGENT_CARD_WIDTH = 220;
export const CARE_AGENT_CARD_GAP = 16;
export const CARE_AGENT_CARD_GAP_Y = 16;
/** Max agent cards per row inside a ticket — wraps into vertical stacks after this. */
export const CARE_AGENT_COLS = 3;
export const CARE_TICKET_PAD_X = 16;
/** Clears the ticket header (icon + FT label + meta) so agent cards do not cover it. */
export const CARE_TICKET_PAD_TOP = 58;
export const CARE_TICKET_PAD_BOTTOM = 16;
/** Room for status row + pending pills + optional Decidir button. */
export const CARE_AGENT_CARD_MIN_HEIGHT = 142;
export const CARE_TICKET_GAP_X = 32;
export const CARE_TICKET_GAP_Y = 40;
/** Soft wrap width for ticket rows so many FTs use vertical space instead of one long line. */
export const CARE_LAYOUT_MAX_ROW_WIDTH = 1120;
export const CARE_PHASE_NODE_WIDTH = 148;
export const CARE_PHASE_NODE_GAP = 12;
/** Phase strip sits above the orchestrator so phase edges do not cross ticket dispatch. */
const PHASE_ROW_Y = 24;
const ORCH_Y = 120;
const TICKET_START_Y = 230;
const ORCH_HALF_WIDTH = 90;
/** Orch source handle for phase fan (top); dispatch uses the bottom handle. */
export const CARE_ORCH_PHASE_HANDLE = "phases";
export const CARE_ORCH_TICKET_HANDLE = "tickets";
export const CARE_PHASE_ORCH_HANDLE = "orch";

/** Shared stroke for care flow edges — muted solid; dash crawl only when `animated`. */
export const CARE_FLOW_EDGE_STYLE = {
  stroke: "var(--app-border-strong)",
  strokeWidth: 1.5
} as const;

/** Pipeline index for comparing phase progress (agents sits between lanes and hygiene). */
const PHASE_PIPELINE_INDEX: Record<CareOrchestratorPhase, number> = {
  collect: 0,
  classify: 1,
  lanes: 2,
  agents: 3,
  hygiene: 4,
  channel: 5,
  dm: 6,
  done: 7,
  failed: -1
};

export function carePhaseNodeId(kind: CarePhaseNodeKind): string {
  return `phase:${kind}`;
}

/** Deep link to `/prs/decisoes` (same query shape as the care DM decide button). */
export function careDecideUrl(repo: string, number: number, ids: readonly string[]): string {
  return `/prs/decisoes?repo=${encodeURIComponent(repo)}&pr=${number}&ids=${ids.join(",")}`;
}

export function carePhaseNodeState(
  kind: CarePhaseNodeKind,
  phase: CareOrchestratorPhase,
  busy: boolean
): CarePhaseNodeState {
  if (busy && phase === kind) {
    return "active";
  }
  if (phase === "failed") {
    return "idle";
  }
  if (phase === "done" || PHASE_PIPELINE_INDEX[phase] > PHASE_PIPELINE_INDEX[kind]) {
    return "completed";
  }
  return "idle";
}

export function careAgentGridCols(prCount: number): number {
  return Math.min(Math.max(prCount, 1), CARE_AGENT_COLS);
}

export function careAgentGridRows(prCount: number): number {
  return Math.ceil(Math.max(prCount, 1) / CARE_AGENT_COLS);
}

export function careTicketGroupWidth(prCount: number): number {
  const cols = careAgentGridCols(prCount);
  return CARE_TICKET_PAD_X * 2 + cols * CARE_AGENT_CARD_WIDTH + (cols - 1) * CARE_AGENT_CARD_GAP;
}

function countAgentBadges(agent: CareLiveAgentNode): number {
  const pendingDecision = careAgentHasPendingDecision(agent);
  const pendingAction = careAgentHasPendingAction(agent);
  const pendingWait = careAgentHasPendingWait(agent);
  const awaitingApproval = careAgentAwaitingApproval(agent);
  let count = 0;
  if (agent.status === "ready") {
    count += 1;
  }
  if (pendingDecision) {
    count += 1;
  }
  if (pendingAction) {
    count += 1;
  }
  if (pendingWait) {
    count += 1;
  }
  if (awaitingApproval) {
    count += 1;
  }
  for (const item of agent.pending) {
    if (agent.status === "ready" && item === "notify_ready") {
      continue;
    }
    if (
      (pendingDecision || pendingAction || pendingWait) &&
      (item === "decision" || item === "remind_decision" || item === "recheck_wait")
    ) {
      continue;
    }
    count += 1;
  }
  return count;
}

/**
 * Conservative height estimate for an agent card so its parent ticket group
 * always fits badges, Decidir/Fazer buttons, summary and error without
 * clamping or overlapping the ticket header or the next row.
 */
export function careAgentCardHeight(agent: CareLiveAgentNode): number {
  const badgeCount = countAgentBadges(agent);
  const badgeRows = badgeCount <= 3 ? badgeCount : Math.ceil(badgeCount * 0.75);
  const hasButtons = (agent.decisionIds?.length ?? 0) > 0 || (agent.actionIds?.length ?? 0) > 0;
  let height = 66; // vertical padding + border + title + repo/status + safety buffer
  if (agent.status === "running") {
    height += 34; // command-line activity box shown below "rodando"
  }
  if (badgeRows > 0) {
    height += 8 + badgeRows * 28;
  }
  if (hasButtons) {
    height += 36;
  }
  if (agent.summary) {
    height += 24;
  }
  if (agent.error) {
    height += 24;
  }
  return Math.max(CARE_AGENT_CARD_MIN_HEIGHT, height);
}

export function careTicketRowHeights(agents: readonly CareLiveAgentNode[]): number[] {
  const rows = careAgentGridRows(agents.length);
  const heights = Array.from({ length: rows }, () => CARE_AGENT_CARD_MIN_HEIGHT);
  agents.forEach((agent, index) => {
    const row = Math.floor(index / CARE_AGENT_COLS);
    heights[row] = Math.max(heights[row]!, careAgentCardHeight(agent));
  });
  return heights;
}

export function careTicketGroupHeight(prCount: number): number {
  const rows = careAgentGridRows(prCount);
  return (
    CARE_TICKET_PAD_TOP +
    rows * CARE_AGENT_CARD_MIN_HEIGHT +
    (rows - 1) * CARE_AGENT_CARD_GAP_Y +
    CARE_TICKET_PAD_BOTTOM
  );
}

export function careTicketGroupHeightForAgents(agents: readonly CareLiveAgentNode[]): number {
  const rowHeights = careTicketRowHeights(agents);
  const contentHeight = rowHeights.reduce((sum, height) => sum + height, 0);
  return (
    CARE_TICKET_PAD_TOP +
    contentHeight +
    Math.max(0, rowHeights.length - 1) * CARE_AGENT_CARD_GAP_Y +
    CARE_TICKET_PAD_BOTTOM
  );
}

type FlowNodeData =
  | CareOrchestratorNodeData
  | CarePhaseNodeData
  | CareAgentFlowNodeData
  | CareTicketFlowNodeData;

function ticketKey(ft: string | null | undefined): string {
  return ft && ft.trim() ? ft.trim() : "";
}

function groupAgentsByTicket(agents: readonly CareLiveAgentNode[]): Array<{
  ft: string | null;
  id: string;
  agents: CareLiveAgentNode[];
}> {
  const order: string[] = [];
  const buckets = new Map<string, CareLiveAgentNode[]>();
  for (const agent of agents) {
    const key = ticketKey(agent.ft);
    if (!buckets.has(key)) {
      order.push(key);
      buckets.set(key, []);
    }
    buckets.get(key)!.push(agent);
  }
  return order.map((key) => {
    const ft = key || null;
    return { ft, id: careTicketNodeId(ft), agents: buckets.get(key)! };
  });
}

function countChainRoots(
  agents: readonly CareLiveAgentNode[],
  chainTargets: ReadonlySet<string>
): number {
  const work = agents.filter((agent) => !CARE_AGENT_NON_WORK_STATUSES.has(agent.status));
  if (work.length === 0) {
    return 0;
  }
  return Math.max(
    work.filter((agent) => !chainTargets.has(agent.id)).length,
    1
  );
}

type TicketLayout = {
  id: string;
  ft: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rowHeights: number[];
  agents: CareLiveAgentNode[];
  agentCount: number;
  readyCount: number;
};

/** Pack ticket boxes left-to-right, wrapping onto new rows past CARE_LAYOUT_MAX_ROW_WIDTH. */
export function packTicketRows(
  tickets: Array<{ id: string; width: number; height: number }>,
  maxRowWidth = CARE_LAYOUT_MAX_ROW_WIDTH
): Array<Array<{ id: string; width: number; height: number; x: number; y: number }>> {
  const rows: Array<Array<{ id: string; width: number; height: number }>> = [];
  let current: Array<{ id: string; width: number; height: number }> = [];
  let currentWidth = 0;

  for (const ticket of tickets) {
    const nextWidth =
      current.length === 0 ? ticket.width : currentWidth + CARE_TICKET_GAP_X + ticket.width;
    if (current.length > 0 && nextWidth > maxRowWidth) {
      rows.push(current);
      current = [ticket];
      currentWidth = ticket.width;
    } else {
      current.push(ticket);
      currentWidth = nextWidth;
    }
  }
  if (current.length > 0) {
    rows.push(current);
  }

  const rowWidths = rows.map((row) =>
    row.reduce((sum, ticket, index) => sum + ticket.width + (index > 0 ? CARE_TICKET_GAP_X : 0), 0)
  );
  const contentWidth = Math.max(...rowWidths, careTicketGroupWidth(1));

  let y = TICKET_START_Y;
  return rows.map((row, rowIndex) => {
    const rowWidth = rowWidths[rowIndex]!;
    const rowHeight = Math.max(...row.map((ticket) => ticket.height));
    let x = (contentWidth - rowWidth) / 2;
    const placed = row.map((ticket) => {
      const next = { ...ticket, x, y };
      x += ticket.width + CARE_TICKET_GAP_X;
      return next;
    });
    y += rowHeight + CARE_TICKET_GAP_Y;
    return placed;
  });
}

/** Positions orchestrator → ticket groups → nested agent cards; edges keep their kind in `data`. */
export function careGraphToFlowElements(
  graph: CareLiveGraph,
  options: { busy?: boolean } = {}
): {
  nodes: Array<Node<FlowNodeData>>;
  edges: Edge[];
} {
  const groups = groupAgentsByTicket(graph.agents);
  const chainTargets = new Set(
    graph.edges.filter((edge) => edge.kind === "chain").map((edge) => edge.target)
  );

  const sized = groups.map((group) => {
    const rowHeights = careTicketRowHeights(group.agents);
    return {
      id: group.id,
      ft: group.ft,
      width: careTicketGroupWidth(group.agents.length),
      height: careTicketGroupHeightForAgents(group.agents),
      rowHeights,
      agents: group.agents,
      agentCount: countChainRoots(group.agents, chainTargets),
      readyCount: group.agents.filter((agent) => agent.status === "ready").length
    };
  });

  const packedRows = packTicketRows(sized);
  const ticketLayouts: TicketLayout[] = packedRows.flatMap((row) =>
    row.map((placed) => {
      const source = sized.find((ticket) => ticket.id === placed.id)!;
      return {
        id: source.id,
        ft: source.ft,
        x: placed.x,
        y: placed.y,
        width: placed.width,
        height: placed.height,
        rowHeights: source.rowHeights,
        agents: source.agents,
        agentCount: source.agentCount,
        readyCount: source.readyCount
      };
    })
  );

  const phaseRowWidth =
    CARE_PHASE_NODE_KINDS.length * CARE_PHASE_NODE_WIDTH +
    (CARE_PHASE_NODE_KINDS.length - 1) * CARE_PHASE_NODE_GAP;
  const contentWidth = Math.max(
    ...ticketLayouts.map((ticket) => ticket.x + ticket.width),
    careTicketGroupWidth(1),
    phaseRowWidth,
    ORCH_HALF_WIDTH * 2
  );
  const orchX = contentWidth / 2 - ORCH_HALF_WIDTH;
  const busy = Boolean(options.busy);
  const phase = graph.orchestrator.phase;

  const nodes: Array<Node<FlowNodeData>> = [
    {
      id: CARE_ORCHESTRATOR_ID,
      type: "careOrchestrator",
      position: { x: orchX, y: ORCH_Y },
      data: {
        phase,
        label: "Orquestrador",
        busy
      },
      draggable: false,
      selectable: false
    }
  ];

  const phaseStartX = (contentWidth - phaseRowWidth) / 2;
  const durations = graph.phaseDurationsMs ?? {};
  CARE_PHASE_NODE_KINDS.forEach((kind, index) => {
    const state = carePhaseNodeState(kind, phase, busy);
    const durationMs = durations[kind];
    nodes.push({
      id: carePhaseNodeId(kind),
      type: "carePhase",
      position: {
        x: phaseStartX + index * (CARE_PHASE_NODE_WIDTH + CARE_PHASE_NODE_GAP),
        y: PHASE_ROW_Y
      },
      data: {
        kind,
        label: ptBR.prCare.flow.phase(kind),
        state,
        ...(typeof durationMs === "number" ? { durationMs } : {}),
        ...(state === "active" && graph.phaseStartedAt
          ? { activeStartedAt: graph.phaseStartedAt }
          : {})
      },
      style: { width: CARE_PHASE_NODE_WIDTH, pointerEvents: "none" },
      draggable: false,
      selectable: false
    });
  });

  for (const ticket of ticketLayouts) {
    nodes.push({
      id: ticket.id,
      type: "careTicket",
      position: { x: ticket.x, y: ticket.y },
      data: {
        ft: ticket.ft,
        label: ticket.ft ?? ptBR.prCare.flow.ticketNoFt,
        agentCount: ticket.agentCount,
        readyCount: ticket.readyCount,
        prCount: ticket.agents.length
      },
      // none on the group shell so nested agent cards receive clicks; header link opts back in.
      style: { width: ticket.width, height: ticket.height, pointerEvents: "none" },
      draggable: false,
      selectable: false
    });

    const rowOffsets: number[] = [];
    let offsetY = CARE_TICKET_PAD_TOP;
    for (const rowHeight of ticket.rowHeights) {
      rowOffsets.push(offsetY);
      offsetY += rowHeight + CARE_AGENT_CARD_GAP_Y;
    }

    ticket.agents.forEach((agent, index) => {
      const col = index % CARE_AGENT_COLS;
      const row = Math.floor(index / CARE_AGENT_COLS);
      nodes.push({
        id: agent.id,
        type: "careAgent",
        parentId: ticket.id,
        position: {
          x: CARE_TICKET_PAD_X + col * (CARE_AGENT_CARD_WIDTH + CARE_AGENT_CARD_GAP),
          y: rowOffsets[row]!
        },
        data: { ...agent, label: agent.prKey },
        // React Flow sets pointer-events:none when the node is not selectable/draggable.
        style: { width: CARE_AGENT_CARD_WIDTH, pointerEvents: "all" },
        draggable: false,
        selectable: false
      });
    });
  }

  const ticketByAgentId = new Map<string, string>();
  for (const ticket of ticketLayouts) {
    for (const agent of ticket.agents) {
      ticketByAgentId.set(agent.id, ticket.id);
    }
  }

  const edges: Edge[] = [];

  for (const kind of CARE_PHASE_NODE_KINDS) {
      edges.push({
        id: `phase:${kind}`,
        source: CARE_ORCHESTRATOR_ID,
        sourceHandle: CARE_ORCH_PHASE_HANDLE,
        target: carePhaseNodeId(kind),
        targetHandle: CARE_PHASE_ORCH_HANDLE,
        type: "smoothstep",
        animated: busy && phase === kind,
        style: CARE_FLOW_EDGE_STYLE,
        data: { kind: "phase" }
      });
    }

  const seenDispatchTickets = new Set<string>();

  for (const edge of graph.edges) {
    if (edge.kind === "dispatch") {
      const ticketId = ticketByAgentId.get(edge.target);
      if (!ticketId || seenDispatchTickets.has(ticketId)) {
        continue;
      }
      seenDispatchTickets.add(ticketId);
      edges.push({
        id: `dispatch:${ticketId}`,
        source: CARE_ORCHESTRATOR_ID,
        sourceHandle: CARE_ORCH_TICKET_HANDLE,
        target: ticketId,
        type: "smoothstep",
        animated: busy,
        style: CARE_FLOW_EDGE_STYLE,
        data: { kind: "dispatch" }
      });
      continue;
    }

    edges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "smoothstep",
      animated: false,
      style: CARE_FLOW_EDGE_STYLE,
      label: edge.kind === "chain" ? "pilha" : undefined,
      data: { kind: edge.kind }
    });
  }

  // Graphs without stored dispatch edges still need orch → ticket links.
  if (edges.every((edge) => edge.data?.kind !== "dispatch")) {
    for (const ticket of ticketLayouts) {
      edges.push({
        id: `dispatch:${ticket.id}`,
        source: CARE_ORCHESTRATOR_ID,
        sourceHandle: CARE_ORCH_TICKET_HANDLE,
        target: ticket.id,
        type: "smoothstep",
        animated: busy,
        style: CARE_FLOW_EDGE_STYLE,
        data: { kind: "dispatch" }
      });
    }
  }

  return { nodes, edges };
}

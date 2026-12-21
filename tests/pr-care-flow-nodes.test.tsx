import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@xyflow/react", () => ({
  Handle: () => null,
  Position: { Top: "top", Bottom: "bottom" }
}));

import {
  CareAgentNode,
  CarePhaseNode,
  CareTicketGroupNode
} from "@/modules/pr-care/components/pr-care-flow-nodes";
import { CARE_PHASE_NODE_KINDS, type CarePhaseNodeKind } from "@/modules/pr-care/lib/to-flow-elements";

const copy = ptBR.prCare.flow;

const PHASE_TONE: Record<CarePhaseNodeKind, string> = {
  collect: "care-phase-collect",
  classify: "care-phase-jira",
  lanes: "care-phase-jira",
  hygiene: "care-phase-hygiene",
  channel: "care-phase-channel",
  dm: "care-phase-dm"
};

const PHASE_ICON: Record<CarePhaseNodeKind, string> = {
  collect: "git-branch",
  classify: "jira",
  lanes: "jira",
  hygiene: "user-round",
  channel: "megaphone",
  dm: "message-square"
};

const nodeChrome = {
  dragging: false,
  zIndex: 1,
  selectable: false,
  deletable: false,
  selected: false,
  draggable: false,
  isConnectable: false,
  positionAbsoluteX: 0,
  positionAbsoluteY: 0
} as const;

afterEach(() => {
  cleanup();
});

describe("CareTicketGroupNode links", () => {
  it("links the FT label to Jira browse", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <CareTicketGroupNode
        id="ticket:FT-1"
        data={{
          ft: "FT-1",
          label: "FT-1",
          agentCount: 1,
          readyCount: 0,
          prCount: 1
        }}
        type="careTicket"
        dragging={false}
        zIndex={1}
        selectable={false}
        deletable={false}
        selected={false}
        draggable={false}
        isConnectable={false}
        positionAbsoluteX={0}
        positionAbsoluteY={0}
      />
    );
    const link = screen.getByTestId("care-ticket-link-FT-1");
    expect(link).toHaveAttribute("href", "https://jusfy.atlassian.net/browse/FT-1");
    expect(link).toHaveAttribute("aria-label", copy.openTicketAria("FT-1"));
    expect(screen.getByTestId("care-ticket-node-FT-1")).toHaveClass("panel-inset");
    expect(screen.getByTestId("care-ticket-node-FT-1")).not.toHaveClass("panel-dashed");
    link.click();
    expect(openSpy).toHaveBeenCalledWith(
      "https://jusfy.atlassian.net/browse/FT-1",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("keeps Sem FT as plain text", () => {
    render(
      <CareTicketGroupNode
        id="ticket:none"
        data={{
          ft: null,
          label: copy.ticketNoFt,
          agentCount: 1,
          readyCount: 0,
          prCount: 1
        }}
        type="careTicket"
        dragging={false}
        zIndex={1}
        selectable={false}
        deletable={false}
        selected={false}
        draggable={false}
        isConnectable={false}
        positionAbsoluteX={0}
        positionAbsoluteY={0}
      />
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(copy.ticketNoFt)).toBeInTheDocument();
  });
});

describe("CareAgentNode links", () => {
  it("opens the GitHub PR when the card is activated", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <CareAgentNode
        id="agent:just-front#230"
        data={{
          id: "agent:just-front#230",
          prKey: "just-front#230",
          repo: "just-front",
          number: 230,
          ft: "FT-1",
          pending: [],
          status: "succeeded",
          label: "just-front#230"
        }}
        type="careAgent"
        dragging={false}
        zIndex={1}
        selectable={false}
        deletable={false}
        selected={false}
        draggable={false}
        isConnectable={false}
        positionAbsoluteX={0}
        positionAbsoluteY={0}
      />
    );
    const card = screen.getByTestId("care-agent-node-just-front#230");
    expect(card).toHaveAttribute("aria-label", copy.openPrAria("just-front#230"));
    card.click();
    expect(openSpy).toHaveBeenCalledWith(
      "https://github.com/jusfy/just-front/pull/230",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("shows mergeada status for a post-merge grace card", () => {
    render(
      <CareAgentNode
        id="agent:jusfy-lawsuit-front#258"
        data={{
          id: "agent:jusfy-lawsuit-front#258",
          prKey: "jusfy-lawsuit-front#258",
          repo: "jusfy-lawsuit-front",
          number: 258,
          ft: "FT-6213",
          pending: [],
          status: "merged",
          label: "jusfy-lawsuit-front#258"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByText(copy.agentStatus("merged"))).toBeInTheDocument();
  });

  it("shows ready, pending-decision and awaiting-approval situation badges", () => {
    const { unmount } = render(
      <CareAgentNode
        id="agent:repo#ready"
        data={{
          id: "agent:repo#ready",
          prKey: "repo#ready",
          repo: "repo",
          number: 1,
          ft: "FT-1",
          pending: ["notify_ready"],
          status: "ready",
          review: "APPROVED",
          label: "repo#ready"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-agent-badge-ready-repo#ready")).toHaveTextContent(copy.readyBadge);
    unmount();

    const { unmount: unmountDecision } = render(
      <CareAgentNode
        id="agent:repo#decide"
        data={{
          id: "agent:repo#decide",
          prKey: "repo#decide",
          repo: "repo",
          number: 2,
          ft: "FT-1",
          pending: ["decision"],
          decisionIds: ["D1"],
          status: "watching",
          review: "REVIEW_REQUIRED",
          label: "repo#decide"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-agent-badge-decision-repo#decide")).toHaveTextContent(
      copy.pendingDecisionBadge
    );
    expect(screen.queryByText(copy.pending("decision"))).toBeNull();
    unmountDecision();

    render(
      <CareAgentNode
        id="agent:repo#approve"
        data={{
          id: "agent:repo#approve",
          prKey: "repo#approve",
          repo: "repo",
          number: 3,
          ft: "FT-1",
          pending: [],
          status: "watching",
          review: "REVIEW_REQUIRED",
          label: "repo#approve"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-agent-badge-approval-repo#approve")).toHaveTextContent(
      copy.awaitingApprovalBadge
    );
  });

  it("shows Decidir when decisionIds present", () => {
    render(
      <CareAgentNode
        id="agent:repo#1"
        data={{
          id: "agent:repo#1",
          prKey: "repo#1",
          repo: "repo",
          number: 1,
          ft: "FT-1",
          pending: ["decision"],
          decisionIds: ["D1"],
          status: "watching",
          label: "repo#1"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByRole("button", { name: copy.decideAria("repo#1") })).toBeInTheDocument();
    expect(screen.getByText(copy.decide)).toBeInTheDocument();
  });

  it("Decidir opens decisoes URL in new tab", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <CareAgentNode
        id="agent:front#10"
        data={{
          id: "agent:front#10",
          prKey: "front#10",
          repo: "front",
          number: 10,
          ft: "FT-1",
          pending: ["decision"],
          decisionIds: ["D1", "D2"],
          status: "watching",
          label: "front#10"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    screen.getByRole("button", { name: copy.decideAria("front#10") }).click();
    expect(openSpy).toHaveBeenCalledWith(
      "/prs/decisoes?repo=front&pr=10&ids=D1,D2",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("Decidir click does not open GitHub", () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <CareAgentNode
        id="agent:front#11"
        data={{
          id: "agent:front#11",
          prKey: "front#11",
          repo: "front",
          number: 11,
          ft: "FT-1",
          pending: ["decision"],
          decisionIds: ["D3"],
          status: "watching",
          label: "front#11"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    screen.getByRole("button", { name: copy.decideAria("front#11") }).click();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy.mock.calls[0]![0]).toBe("/prs/decisoes?repo=front&pr=11&ids=D3");
    openSpy.mockRestore();
  });

  it("hides Decidir without decisionIds", () => {
    const { unmount } = render(
      <CareAgentNode
        id="agent:front#12"
        data={{
          id: "agent:front#12",
          prKey: "front#12",
          repo: "front",
          number: 12,
          ft: "FT-1",
          pending: ["decision"],
          status: "watching",
          label: "front#12"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.queryByRole("button", { name: copy.decideAria("front#12") })).toBeNull();
    expect(screen.queryByText(copy.decide)).toBeNull();
    unmount();

    render(
      <CareAgentNode
        id="agent:front#13"
        data={{
          id: "agent:front#13",
          prKey: "front#13",
          repo: "front",
          number: 13,
          ft: "FT-1",
          pending: ["decision", "remind_decision"],
          decisionIds: [],
          status: "watching",
          label: "front#13"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.queryByRole("button", { name: copy.decideAria("front#13") })).toBeNull();
    expect(screen.queryByText(copy.decide)).toBeNull();
  });

  it("styles Decidir button red when at least one decision is blocking", () => {
    const { rerender } = render(
      <CareAgentNode
        id="agent:repo#blk"
        data={{
          id: "agent:repo#blk",
          prKey: "repo#blk",
          repo: "repo",
          number: 20,
          ft: "FT-1",
          pending: ["decision"],
          decisionIds: ["D1"],
          hasBlockingDecision: true,
          status: "watching",
          label: "repo#blk"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    const blockingButton = screen.getByTestId("care-agent-decide-repo#blk");
    expect(blockingButton).toHaveAttribute("data-blocking", "true");
    expect(blockingButton.className).toContain("226,85,96");

    rerender(
      <CareAgentNode
        id="agent:repo#blk"
        data={{
          id: "agent:repo#blk",
          prKey: "repo#blk",
          repo: "repo",
          number: 20,
          ft: "FT-1",
          pending: ["decision"],
          decisionIds: ["D1"],
          hasBlockingDecision: false,
          status: "watching",
          label: "repo#blk"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    const normalButton = screen.getByTestId("care-agent-decide-repo#blk");
    expect(normalButton).not.toHaveAttribute("data-blocking");
    expect(normalButton.className).not.toContain("226,85,96");
  });

  it("shows wait badge without Decidir or Fazer", () => {
    render(
      <CareAgentNode
        id="agent:repo#wait"
        data={{
          id: "agent:repo#wait",
          prKey: "repo#wait",
          repo: "repo",
          number: 21,
          ft: "FT-1",
          pending: ["decision"],
          hasWait: true,
          status: "watching",
          label: "repo#wait"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-agent-badge-wait-repo#wait")).toHaveTextContent(copy.pendingWaitBadge);
    expect(screen.queryByRole("button", { name: copy.decideAria("repo#wait") })).toBeNull();
    expect(screen.queryByRole("button", { name: copy.actionAria("repo#wait") })).toBeNull();
  });

  it("clamps long summary and error to one line with full text in title", () => {
    const summary =
      "Merge da main resolvendo conflito em env.schema.spec.ts (100 testes do spec e 408 do módulo justracker passando)";
    const error = "agente falhou: timeout depois de tentar merge e rodar a suíte inteira de novo";
    render(
      <CareAgentNode
        id="agent:repo#long"
        data={{
          id: "agent:repo#long",
          prKey: "repo#long",
          repo: "repo",
          number: 99,
          ft: "FT-1",
          pending: ["conflict"],
          status: "succeeded",
          label: "repo#long",
          summary,
          error
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    const summaryEl = screen.getByTestId("care-agent-summary-repo#long");
    expect(summaryEl).toHaveClass("line-clamp-1");
    expect(summaryEl).toHaveAttribute("title", summary);
    const errorEl = screen.getByTestId("care-agent-error-repo#long");
    expect(errorEl).toHaveClass("line-clamp-1");
    expect(errorEl).toHaveAttribute("title", error);
  });
});

describe("CarePhaseNode duration and live counter", () => {
  it("shows closed phase duration", () => {
    render(
      <CarePhaseNode
        id="phase:collect"
        data={{
          kind: "collect",
          label: copy.phase("collect"),
          state: "completed",
          durationMs: 12_000
        }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-phase-duration-collect")).toHaveTextContent("12s");
  });

  it("omits duration when missing", () => {
    render(
      <CarePhaseNode
        id="phase:collect"
        data={{ kind: "collect", label: copy.phase("collect"), state: "idle" }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    expect(screen.queryByTestId("care-phase-duration-collect")).toBeNull();
  });

  it("active shows live counter", () => {
    vi.useFakeTimers();
    const startedAt = new Date(Date.now() - 5_000).toISOString();
    render(
      <CarePhaseNode
        id="phase:collect"
        data={{
          kind: "collect",
          label: copy.phase("collect"),
          state: "active",
          durationMs: 99_000,
          activeStartedAt: startedAt
        }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    const duration = screen.getByTestId("care-phase-duration-collect");
    expect(duration).toHaveTextContent("5s");
    expect(duration).not.toHaveTextContent("99s");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("care-phase-duration-collect")).toHaveTextContent("6s");
    vi.useRealTimers();
  });

  it("completed shows closed duration after active", () => {
    vi.useFakeTimers();
    const startedAt = new Date(Date.now() - 3_000).toISOString();
    const { rerender } = render(
      <CarePhaseNode
        id="phase:collect"
        data={{
          kind: "collect",
          label: copy.phase("collect"),
          state: "active",
          durationMs: 99_000,
          activeStartedAt: startedAt
        }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-phase-duration-collect")).toHaveTextContent("3s");
    expect(screen.getByTestId("care-phase-duration-collect")).not.toHaveTextContent("99s");
    rerender(
      <CarePhaseNode
        id="phase:collect"
        data={{
          kind: "collect",
          label: copy.phase("collect"),
          state: "completed",
          durationMs: 8_000
        }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-phase-duration-collect")).toHaveTextContent("8s");
    vi.useRealTimers();
  });

  it("active without start omits counter", () => {
    render(
      <CarePhaseNode
        id="phase:collect"
        data={{
          kind: "collect",
          label: copy.phase("collect"),
          state: "active",
          durationMs: 12_000
        }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    expect(screen.queryByTestId("care-phase-duration-collect")).toBeNull();
  });
});

describe("CarePhaseNode tokens and active ring", () => {
  it("CarePhaseNode tokens and active ring", () => {
    for (const kind of CARE_PHASE_NODE_KINDS) {
      cleanup();
      render(
        <CarePhaseNode
          id={`phase:${kind}`}
          data={{
            kind,
            label: copy.phase(kind),
            state: "idle"
          }}
          type="carePhase"
          {...nodeChrome}
        />
      );
      const node = screen.getByTestId(`care-phase-node-${kind}`);
      expect(node.className).toContain(PHASE_TONE[kind]);
      expect(node).toHaveAttribute("data-icon", PHASE_ICON[kind]);
      expect(node).toHaveAttribute("data-state", "idle");
      expect(screen.getByTestId(`care-phase-icon-${PHASE_ICON[kind]}`)).toBeInTheDocument();
      expect(screen.getByText(copy.phase(kind))).toBeInTheDocument();
    }

    cleanup();
    const { container } = render(
      <CarePhaseNode
        id="phase:collect"
        data={{ kind: "collect", label: copy.phase("collect"), state: "active" }}
        type="carePhase"
        {...nodeChrome}
      />
    );
    const active = screen.getByTestId("care-phase-node-collect");
    expect(active).toHaveAttribute("data-active", "true");
    expect(active).toHaveAttribute("data-icon", "git-branch");
    expect(container.querySelector(".care-phase-busy-ring")).not.toBeNull();
  });
});

describe("CareAgentNode running activity box", () => {
  it("shows a command-line box with the live activity while running and hides it when idle", () => {
    render(
      <CareAgentNode
        id="agent:jusfy-lawsuit#685"
        data={{
          id: "agent:jusfy-lawsuit#685",
          prKey: "jusfy-lawsuit#685",
          label: "jusfy-lawsuit#685",
          repo: "jusfy-lawsuit",
          number: 685,
          ft: "FT-6115",
          pending: ["comments"],
          status: "running",
          activity: "Rodando testes"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    const box = screen.getByTestId("care-agent-activity-jusfy-lawsuit#685");
    expect(box).toHaveTextContent("$");
    expect(box).toHaveTextContent("Rodando testes");
    expect(box).toHaveAttribute("title", "Rodando testes");

    cleanup();
    render(
      <CareAgentNode
        id="agent:jusfy-lawsuit#685"
        data={{
          id: "agent:jusfy-lawsuit#685",
          prKey: "jusfy-lawsuit#685",
          label: "jusfy-lawsuit#685",
          repo: "jusfy-lawsuit",
          number: 685,
          ft: "FT-6115",
          pending: ["comments"],
          status: "running"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.getByTestId("care-agent-activity-jusfy-lawsuit#685")).toHaveTextContent(
      copy.activityStarting
    );

    cleanup();
    render(
      <CareAgentNode
        id="agent:jusfy-lawsuit#685"
        data={{
          id: "agent:jusfy-lawsuit#685",
          prKey: "jusfy-lawsuit#685",
          label: "jusfy-lawsuit#685",
          repo: "jusfy-lawsuit",
          number: 685,
          ft: "FT-6115",
          pending: ["comments"],
          status: "succeeded",
          activity: "Rodando testes"
        }}
        type="careAgent"
        {...nodeChrome}
      />
    );
    expect(screen.queryByTestId("care-agent-activity-jusfy-lawsuit#685")).toBeNull();
  });
});

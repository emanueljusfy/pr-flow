import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@xyflow/react", () => ({
  Handle: () => null,
  Position: { Top: "top", Bottom: "bottom" }
}));

import {
  CareAgentNode,
  CareTicketGroupNode
} from "@/modules/pr-care/components/pr-care-flow-nodes";

const copy = ptBR.prCare.flow;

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
    expect(screen.getByText(copy.agentStatus("merged"))).toBeInTheDocument();
  });
});

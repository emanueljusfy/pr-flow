import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KanbanPage } from "@/modules/kanban/components/kanban-page";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@/modules/kanban/lib/kanban-service", () => ({}));

function stubBoardApis(board: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ board })
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener() {}
      close() {}
    }
  );
  return fetchMock;
}

describe("KanbanPage", () => {
  it("shows loading error and board chrome in pt-BR", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener() {}
        close() {}
      }
    );

    render(<KanbanPage />);
    expect(await screen.findByText(ptBR.kanban.loadError)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: ptBR.kanban.retry })).toBeInTheDocument();

    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        board: {
          columns: [
            {
              id: "c1",
              name: "A fazer",
              position: 0,
              createdAt: 1,
              updatedAt: 1,
              cards: []
            }
          ]
        }
      })
    });

    screen.getByRole("button", { name: ptBR.kanban.retry }).click();
    expect(await screen.findByLabelText(ptBR.kanban.boardAriaLabel)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: ptBR.kanban.addColumn })).toBeInTheDocument();
    expect(screen.getByLabelText(ptBR.kanban.columnAriaLabel("A fazer"))).toBeInTheDocument();
  });

  it("shows only the card title on the board and opens description in a modal on click", async () => {
    stubBoardApis({
      columns: [
        {
          id: "c1",
          name: "A fazer",
          position: 0,
          createdAt: 1,
          updatedAt: 1,
          cards: [
            {
              id: "card-1",
              columnId: "c1",
              title: "FT-6201 Criar clientes",
              description: "Detalhe longo do card com link https://example.com",
              position: 0,
              createdAt: 1,
              updatedAt: 1
            }
          ]
        }
      ]
    });

    render(<KanbanPage />);

    expect(await screen.findByText("FT-6201 Criar clientes")).toBeInTheDocument();
    expect(screen.queryByText("Detalhe longo do card com link https://example.com")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(ptBR.kanban.openCardAriaLabel("FT-6201 Criar clientes")));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByDisplayValue("FT-6201 Criar clientes")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Detalhe longo do card com link https://example.com")).toBeInTheDocument();
  });
});

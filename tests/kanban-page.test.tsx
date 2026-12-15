import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KanbanPage } from "@/modules/kanban/components/kanban-page";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@/modules/kanban/lib/kanban-service", () => ({}));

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
});

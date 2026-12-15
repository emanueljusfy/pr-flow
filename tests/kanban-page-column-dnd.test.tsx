import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KanbanPage } from "@/modules/kanban/components/kanban-page";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@/modules/kanban/lib/kanban-service", () => ({}));

type ColumnSeed = {
  id: string;
  name: string;
  position: number;
  cards: { id: string; columnId: string; title: string; description: string; position: number }[];
};

function boardPayload(columns: ColumnSeed[]) {
  return {
    board: {
      columns: columns.map((column) => ({
        ...column,
        createdAt: 1,
        updatedAt: 1,
        cards: column.cards.map((card) => ({
          ...card,
          createdAt: 1,
          updatedAt: 1
        }))
      }))
    }
  };
}

const seedColumns: ColumnSeed[] = [
  { id: "A", name: "A", position: 0, cards: [] },
  { id: "B", name: "B", position: 1, cards: [] },
  {
    id: "C",
    name: "C",
    position: 2,
    cards: [
      {
        id: "card-1",
        columnId: "C",
        title: "Card um",
        description: "",
        position: 0
      }
    ]
  }
];

function stubEventSource() {
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener() {}
      close() {}
    }
  );
}

function dataTransferWith(store: Record<string, string>) {
  return {
    dataTransfer: {
      setData(type: string, value: string) {
        store[type] = value;
      },
      getData(type: string) {
        return store[type] ?? "";
      },
      effectAllowed: "all" as const,
      dropEffect: "move" as const
    }
  };
}

async function renderBoard(fetchMock: ReturnType<typeof vi.fn>) {
  stubEventSource();
  vi.stubGlobal("fetch", fetchMock);
  render(<KanbanPage />);
  expect(await screen.findByLabelText(ptBR.kanban.boardAriaLabel)).toBeInTheDocument();
}

function columnHeadersLeftToRight(): string[] {
  const board = screen.getByLabelText(ptBR.kanban.boardAriaLabel);
  return within(board)
    .getAllByLabelText(/Mover coluna/)
    .map((el) => el.getAttribute("aria-label")!.replace("Mover coluna ", ""));
}

describe("KanbanPage column drag-and-drop", () => {
  it("drags column onto another and PUTs new order", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET")) {
        return { ok: true, status: 200, json: async () => boardPayload(seedColumns) };
      }
      if (url.endsWith("/api/kanban/column-order") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { columnIds: string[] };
        const reordered = body.columnIds.map((id, position) => {
          const column = seedColumns.find((c) => c.id === id)!;
          return { ...column, position };
        });
        return {
          ok: true,
          status: 200,
          json: async () => boardPayload(reordered)
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);

    const store: Record<string, string> = {};
    const headerA = screen.getByLabelText(ptBR.kanban.columnHeaderAriaLabel("A"));
    const columnC = screen.getByLabelText(ptBR.kanban.columnAriaLabel("C"));

    fireEvent.dragStart(headerA, dataTransferWith(store));
    expect(store["text/kanban-column"]).toBe("A");
    fireEvent.dragOver(columnC, dataTransferWith(store));
    fireEvent.drop(columnC, dataTransferWith(store));

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(
        ([url, init]) => String(url).includes("/api/kanban/column-order") && init?.method === "PUT"
      );
      expect(put).toBeTruthy();
      const body = JSON.parse(String(put![1]!.body)) as { columnIds: string[] };
      expect(body.columnIds).toEqual(["B", "C", "A"]);
    });

    await waitFor(() => expect(columnHeadersLeftToRight()).toEqual(["B", "C", "A"]));
  });

  it("cancel column drag keeps order without PUT", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET")) {
        return { ok: true, status: 200, json: async () => boardPayload(seedColumns) };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    const before = fetchMock.mock.calls.length;

    const store: Record<string, string> = {};
    fireEvent.dragStart(screen.getByLabelText(ptBR.kanban.columnHeaderAriaLabel("A")), dataTransferWith(store));
    fireEvent.drop(screen.getByLabelText(ptBR.kanban.boardAriaLabel), dataTransferWith(store));

    expect(columnHeadersLeftToRight()).toEqual(["A", "B", "C"]);
    const puts = fetchMock.mock.calls.filter(
      ([url, init]) => String(url).includes("/column-order") && init?.method === "PUT"
    );
    expect(puts).toHaveLength(0);
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it("renaming header is not column-draggable", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET")) {
        return { ok: true, status: 200, json: async () => boardPayload(seedColumns) };
      }
      if (url.includes("/api/kanban/columns/") && init?.method === "PATCH") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            column: { ...seedColumns[0], name: "A", cards: [] }
          })
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);

    fireEvent.click(screen.getByRole("button", { name: `${ptBR.kanban.renameColumn} A` }));
    fireEvent.click(await screen.findByRole("menuitem", { name: ptBR.kanban.renameColumn }));

    const header = screen.getByLabelText(ptBR.kanban.columnHeaderAriaLabel("A"));
    expect(header.getAttribute("draggable")).toBe("false");
    expect(within(header).getByLabelText(ptBR.kanban.columnNameLabel)).toHaveValue("A");

    const store: Record<string, string> = {};
    fireEvent.dragStart(header, dataTransferWith(store));
    expect(store["text/kanban-column"]).toBeUndefined();
  });

  it("card drag still posts move and leaves column order", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET")) {
        return { ok: true, status: 200, json: async () => boardPayload(seedColumns) };
      }
      if (url.includes("/api/kanban/cards/") && url.endsWith("/move") && init?.method === "POST") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            card: {
              id: "card-1",
              columnId: "A",
              title: "Card um",
              description: "",
              position: 0,
              createdAt: 1,
              updatedAt: 1
            }
          })
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);

    const store: Record<string, string> = {};
    const card = screen.getByText("Card um").closest("[draggable]")!;
    const columnA = screen.getByLabelText(ptBR.kanban.columnAriaLabel("A"));

    fireEvent.dragStart(card, dataTransferWith(store));
    expect(store["text/kanban-card"]).toBe("card-1");
    fireEvent.dragOver(columnA, dataTransferWith(store));
    fireEvent.drop(columnA, dataTransferWith(store));

    await waitFor(() => {
      const move = fetchMock.mock.calls.find(
        ([url, init]) => String(url).includes("/cards/card-1/move") && init?.method === "POST"
      );
      expect(move).toBeTruthy();
    });

    const puts = fetchMock.mock.calls.filter(
      ([url, init]) => String(url).includes("/column-order") && init?.method === "PUT"
    );
    expect(puts).toHaveLength(0);
    expect(columnHeadersLeftToRight()).toEqual(["A", "B", "C"]);
  });

  it("failed column-order PUT reloads board from GET", async () => {
    let getCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET")) {
        getCount += 1;
        return { ok: true, status: 200, json: async () => boardPayload(seedColumns) };
      }
      if (url.endsWith("/api/kanban/column-order") && init?.method === "PUT") {
        return { ok: false, status: 500, json: async () => ({ error: "fail" }) };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    expect(getCount).toBe(1);

    const store: Record<string, string> = {};
    fireEvent.dragStart(screen.getByLabelText(ptBR.kanban.columnHeaderAriaLabel("A")), dataTransferWith(store));
    fireEvent.drop(screen.getByLabelText(ptBR.kanban.columnAriaLabel("C")), dataTransferWith(store));

    await waitFor(() => expect(getCount).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(columnHeadersLeftToRight()).toEqual(["A", "B", "C"]));
  });
});

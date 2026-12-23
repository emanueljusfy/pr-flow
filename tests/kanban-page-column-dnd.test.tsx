import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KanbanPage } from "@/modules/kanban/components/kanban-page";
import { ptBR } from "@/modules/messages/pt-BR";

vi.mock("@/modules/kanban/lib/kanban-service", () => ({}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

beforeEach(() => {
  vi.mocked(toast.error).mockClear();
});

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
    expect(toast.error).not.toHaveBeenCalled();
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
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.reorderColumnsFailed, undefined);
  });

  it("restores the column order and warns when the PUT and the reload both fail", async () => {
    let boardGets = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET")) {
        boardGets += 1;
        if (boardGets > 1) {
          throw new Error("offline");
        }
        return { ok: true, status: 200, json: async () => boardPayload(seedColumns) };
      }
      throw new Error("offline");
    });

    await renderBoard(fetchMock);

    const store: Record<string, string> = {};
    fireEvent.dragStart(screen.getByLabelText(ptBR.kanban.columnHeaderAriaLabel("A")), dataTransferWith(store));
    fireEvent.drop(screen.getByLabelText(ptBR.kanban.columnAriaLabel("C")), dataTransferWith(store));
    expect(columnHeadersLeftToRight()).toEqual(["B", "C", "A"]);

    await waitFor(() => expect(boardGets).toBe(2));
    await waitFor(() => expect(columnHeadersLeftToRight()).toEqual(["A", "B", "C"]));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.reorderColumnsFailed, undefined);
  });
});

type FetchResult = { ok: boolean; status: number; json: () => Promise<unknown> };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const twoCardColumns: ColumnSeed[] = [
  { id: "A", name: "A", position: 0, cards: [] },
  {
    id: "C",
    name: "C",
    position: 1,
    cards: [
      { id: "card-1", columnId: "C", title: "Card um", description: "", position: 0 },
      { id: "card-2", columnId: "C", title: "Card dois", description: "", position: 1 }
    ]
  }
];

const card1InA: ColumnSeed[] = [
  {
    id: "A",
    name: "A",
    position: 0,
    cards: [{ id: "card-1", columnId: "A", title: "Card um", description: "", position: 0 }]
  },
  {
    id: "C",
    name: "C",
    position: 1,
    cards: [{ id: "card-2", columnId: "C", title: "Card dois", description: "", position: 0 }]
  }
];

function cardTitlesIn(columnName: string): string[] {
  const column = screen.getByLabelText(ptBR.kanban.columnAriaLabel(columnName));
  return within(column)
    .queryAllByLabelText(/^Abrir card /)
    .map((el) => el.getAttribute("aria-label")!.replace("Abrir card ", ""));
}

function dragCard(title: string, target: HTMLElement) {
  const store: Record<string, string> = {};
  fireEvent.dragStart(screen.getByLabelText(ptBR.kanban.openCardAriaLabel(title)), dataTransferWith(store));
  fireEvent.drop(target, dataTransferWith(store));
}

function isBoardGet(url: string, init?: RequestInit) {
  return url.endsWith("/api/kanban") && (!init || !init.method || init.method === "GET");
}

function isMovePost(url: string, init?: RequestInit) {
  return url.includes("/api/kanban/cards/") && url.endsWith("/move") && init?.method === "POST";
}

const okJson = (body: unknown): FetchResult => ({ ok: true, status: 200, json: async () => body });

describe("KanbanPage optimistic card move", () => {
  it("moves the card before the server answers and keeps it after reconciling", async () => {
    const move = deferred<FetchResult>();
    let serverColumns = twoCardColumns;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(serverColumns));
      }
      if (isMovePost(url, init)) {
        return move.promise;
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    dragCard("Card um", screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));

    expect(cardTitlesIn("A")).toEqual(["Card um"]);
    expect(cardTitlesIn("C")).toEqual(["Card dois"]);
    const post = fetchMock.mock.calls.find(([url, init]) => isMovePost(String(url), init));
    expect(String(post![0])).toContain("/cards/card-1/move");
    expect(JSON.parse(String(post![1]!.body))).toMatchObject({ columnId: "A", position: 0 });

    const getsBefore = fetchMock.mock.calls.filter(([url, init]) => isBoardGet(String(url), init)).length;
    serverColumns = card1InA;
    await act(async () => {
      move.resolve(okJson({ card: { id: "card-1" } }));
    });
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url, init]) => isBoardGet(String(url), init)).length).toBe(
        getsBefore + 1
      )
    );
    expect(cardTitlesIn("A")).toEqual(["Card um"]);
    expect(cardTitlesIn("C")).toEqual(["Card dois"]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("reorders inside the same column optimistically", async () => {
    const move = deferred<FetchResult>();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(twoCardColumns));
      }
      if (isMovePost(url, init)) {
        return move.promise;
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    dragCard("Card dois", screen.getByLabelText(ptBR.kanban.openCardAriaLabel("Card um")));

    expect(cardTitlesIn("C")).toEqual(["Card dois", "Card um"]);
    const post = fetchMock.mock.calls.find(([url, init]) => isMovePost(String(url), init));
    expect(JSON.parse(String(post![1]!.body))).toMatchObject({ columnId: "C", position: 0 });
  });

  it("rolls the card back when the move is rejected and reloads the board", async () => {
    const move = deferred<FetchResult>();
    let getCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        getCount += 1;
        return okJson(boardPayload(twoCardColumns));
      }
      if (isMovePost(url, init)) {
        return move.promise;
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    dragCard("Card um", screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));
    expect(cardTitlesIn("A")).toEqual(["Card um"]);

    await act(async () => {
      move.resolve({ ok: false, status: 500, json: async () => ({ error: "fail" }) });
    });

    await waitFor(() => expect(cardTitlesIn("A")).toEqual([]));
    expect(cardTitlesIn("C")).toEqual(["Card um", "Card dois"]);
    await waitFor(() => expect(getCount).toBe(2));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.moveCardFailed, undefined);
  });

  it("tells why the move was rejected when the card no longer exists", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(twoCardColumns));
      }
      if (isMovePost(url, init)) {
        return { ok: false, status: 404, json: async () => ({ error: "not_found", message: "gone" }) };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    dragCard("Card um", screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.moveCardFailed, {
        description: ptBR.kanban.toasts.reasonNotFound
      })
    );
    await waitFor(() => expect(cardTitlesIn("C")).toEqual(["Card um", "Card dois"]));
  });

  it("rolls the card back when the request fails and the reload fails too", async () => {
    let boardGets = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        boardGets += 1;
        if (boardGets > 1) {
          throw new Error("offline");
        }
        return okJson(boardPayload(twoCardColumns));
      }
      throw new Error("offline");
    });

    await renderBoard(fetchMock);
    dragCard("Card um", screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));

    await waitFor(() => expect(boardGets).toBe(2));
    await waitFor(() => expect(cardTitlesIn("C")).toEqual(["Card um", "Card dois"]));
    expect(cardTitlesIn("A")).toEqual([]);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.moveCardFailed, undefined);
  });

  it("ignores a stale board refetch from SSE while the move is in flight", async () => {
    const move = deferred<FetchResult>();
    let serverColumns = twoCardColumns;
    let getCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        getCount += 1;
        return okJson(boardPayload(serverColumns));
      }
      if (isMovePost(url, init)) {
        return move.promise;
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });
    const sseListeners: (() => void)[] = [];
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener(type: string, listener: () => void) {
          if (type === "board") {
            sseListeners.push(listener);
          }
        }
        close() {}
      }
    );
    render(<KanbanPage />);
    expect(await screen.findByLabelText(ptBR.kanban.boardAriaLabel)).toBeInTheDocument();

    dragCard("Card um", screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));
    expect(cardTitlesIn("A")).toEqual(["Card um"]);

    // Someone else changes the board; the refetch still sees the pre-move snapshot.
    await act(async () => {
      sseListeners.forEach((listener) => listener());
    });
    await waitFor(() => expect(getCount).toBe(2));
    await act(async () => {});
    expect(cardTitlesIn("A")).toEqual(["Card um"]);
    expect(cardTitlesIn("C")).toEqual(["Card dois"]);

    serverColumns = card1InA;
    await act(async () => {
      move.resolve(okJson({ card: { id: "card-1" } }));
    });
    await waitFor(() => expect(getCount).toBe(3));
    expect(cardTitlesIn("A")).toEqual(["Card um"]);
  });

  it("drops an older refetch answer that arrives after a newer one", async () => {
    const staleGet = deferred<FetchResult>();
    let getCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        getCount += 1;
        if (getCount === 2) {
          return staleGet.promise;
        }
        return okJson(boardPayload(getCount === 1 ? twoCardColumns : card1InA));
      }
      if (isMovePost(url, init)) {
        return okJson({ card: { id: "card-1" } });
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });
    const sseListeners: (() => void)[] = [];
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener(type: string, listener: () => void) {
          if (type === "board") {
            sseListeners.push(listener);
          }
        }
        close() {}
      }
    );
    render(<KanbanPage />);
    expect(await screen.findByLabelText(ptBR.kanban.boardAriaLabel)).toBeInTheDocument();

    // Refetch #2 starts before the drop and is still open when the move settles and refetches (#3).
    act(() => sseListeners.forEach((listener) => listener()));
    dragCard("Card um", screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));
    await waitFor(() => expect(getCount).toBe(3));
    await waitFor(() => expect(cardTitlesIn("A")).toEqual(["Card um"]));

    await act(async () => {
      staleGet.resolve(okJson(boardPayload(twoCardColumns)));
    });
    expect(cardTitlesIn("A")).toEqual(["Card um"]);
    expect(cardTitlesIn("C")).toEqual(["Card dois"]);
  });

  it("does not call the server when the card is dropped where it already is", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(twoCardColumns));
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    const before = fetchMock.mock.calls.length;
    dragCard("Card um", screen.getByLabelText(ptBR.kanban.openCardAriaLabel("Card um")));
    dragCard("Card dois", screen.getByLabelText(ptBR.kanban.columnAriaLabel("C")));

    expect(fetchMock.mock.calls.length).toBe(before);
    expect(cardTitlesIn("C")).toEqual(["Card um", "Card dois"]);
  });
});

describe("KanbanPage mutation failures", () => {
  it("explains why a column could not be deleted", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(twoCardColumns));
      }
      if (url.includes("/api/kanban/columns/C") && init?.method === "DELETE") {
        return { ok: false, status: 409, json: async () => ({ error: "column_not_empty", message: "x" }) };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    });

    await renderBoard(fetchMock);
    fireEvent.click(screen.getByRole("button", { name: `${ptBR.kanban.renameColumn} C` }));
    fireEvent.click(await screen.findByRole("menuitem", { name: ptBR.kanban.deleteColumn }));
    fireEvent.click(await screen.findByRole("button", { name: ptBR.kanban.confirmDelete }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.deleteColumnFailed, {
        description: ptBR.kanban.errors.columnNotEmpty
      })
    );
    expect(screen.getByLabelText(ptBR.kanban.columnAriaLabel("C"))).toBeInTheDocument();
  });

  it("warns and keeps the draft when creating a card fails on the network", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(twoCardColumns));
      }
      throw new Error("offline");
    });

    await renderBoard(fetchMock);
    const columnA = within(screen.getByLabelText(ptBR.kanban.columnAriaLabel("A")));
    const titleInput = columnA.getByLabelText(ptBR.kanban.cardTitleLabel);
    fireEvent.change(titleInput, { target: { value: "Card novo" } });
    fireEvent.click(columnA.getByRole("button", { name: ptBR.kanban.addCard }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.addCardFailed, undefined)
    );
    expect(titleInput).toHaveValue("Card novo");
  });

  it("warns and keeps the dialog open when saving a card is rejected", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (isBoardGet(url, init)) {
        return okJson(boardPayload(twoCardColumns));
      }
      return { ok: false, status: 400, json: async () => ({ error: "invalid_body", message: "zod dump" }) };
    });

    await renderBoard(fetchMock);
    fireEvent.click(screen.getByLabelText(ptBR.kanban.openCardAriaLabel("Card um")));
    fireEvent.click(await screen.findByRole("button", { name: ptBR.kanban.save }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(ptBR.kanban.toasts.saveCardFailed, undefined)
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

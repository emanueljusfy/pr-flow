import { describe, expect, it } from "vitest";
import {
  AGENT_ACTOR,
  KanbanError,
  createCard,
  createColumn,
  deleteCard,
  deleteColumn,
  getBoard,
  moveCard,
  renameColumn,
  reorderColumns,
  subscribeKanban,
  updateCard
} from "@/modules/kanban/lib/kanban-service";
import { withKanbanTestDb } from "./kanban-test-db";

const user = { source: "user" as const, clientId: "browser-1" };

describe("kanban-service", () => {
  it("seeds three default columns on first read", () =>
    withKanbanTestDb(() => {
      const board = getBoard();
      expect(board.columns.map((column) => column.name)).toEqual(["A fazer", "Fazendo", "Feito"]);
      expect(board.columns.map((column) => column.position)).toEqual([0, 1, 2]);
      expect(getBoard().columns).toHaveLength(3);
    }));

  it("returns nested columns and cards with positions", () =>
    withKanbanTestDb(() => {
      const board = getBoard();
      const card = createCard(user, board.columns[0]!.id, "Tarefa", "detalhe");
      const next = getBoard();
      expect(next.columns[0]!.cards).toEqual([
        expect.objectContaining({
          id: card.id,
          columnId: board.columns[0]!.id,
          title: "Tarefa",
          description: "detalhe",
          position: 0
        })
      ]);
    }));

  it("creates renames and reorders columns", () =>
    withKanbanTestDb(() => {
      getBoard();
      const created = createColumn(user, "Revisão", 1);
      expect(getBoard().columns.map((column) => column.name)).toEqual([
        "A fazer",
        "Revisão",
        "Fazendo",
        "Feito"
      ]);
      renameColumn(user, created.id, "Em revisão");
      expect(getBoard().columns.find((column) => column.id === created.id)?.name).toBe("Em revisão");

      const ids = getBoard().columns.map((column) => column.id);
      const reordered = reorderColumns(user, [ids[3]!, ids[0]!, ids[1]!, ids[2]!]);
      expect(reordered.columns.map((column) => column.id)).toEqual([ids[3], ids[0], ids[1], ids[2]]);

      expect(() => reorderColumns(user, [ids[0]!])).toThrow(KanbanError);
      expect(getBoard().columns.map((column) => column.id)).toEqual([ids[3], ids[0], ids[1], ids[2]]);
    }));

  it("creates updates and moves cards across columns", () =>
    withKanbanTestDb(() => {
      const board = getBoard();
      const a = board.columns[0]!.id;
      const b = board.columns[1]!.id;
      const first = createCard(user, a, "Um");
      const second = createCard(user, a, "Dois");
      expect(getBoard().columns[0]!.cards.map((card) => card.title)).toEqual(["Um", "Dois"]);

      updateCard(user, second.id, { title: "Dois b", description: "x" });
      expect(getBoard().columns[0]!.cards[1]).toMatchObject({ title: "Dois b", description: "x" });

      moveCard(user, first.id, b, 0);
      const after = getBoard();
      expect(after.columns[0]!.cards.map((card) => card.title)).toEqual(["Dois b"]);
      expect(after.columns[0]!.cards[0]!.position).toBe(0);
      expect(after.columns[1]!.cards.map((card) => ({ title: card.title, position: card.position }))).toEqual([
        { title: "Um", position: 0 }
      ]);
    }));

  it("refuses delete when column has cards", () =>
    withKanbanTestDb(() => {
      const board = getBoard();
      createCard(user, board.columns[0]!.id, "Bloqueia");
      try {
        deleteColumn(user, board.columns[0]!.id);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(KanbanError);
        expect((error as KanbanError).code).toBe("column_not_empty");
      }
      expect(getBoard().columns).toHaveLength(3);

      deleteColumn(user, board.columns[2]!.id);
      expect(getBoard().columns.map((column) => column.name)).toEqual(["A fazer", "Fazendo"]);
    }));

  it("refuses delete of last column", () =>
    withKanbanTestDb(() => {
      const board = getBoard();
      deleteColumn(user, board.columns[1]!.id);
      deleteColumn(user, board.columns[2]!.id);
      const only = getBoard().columns[0]!;
      try {
        deleteColumn(user, only.id);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(KanbanError);
        expect((error as KanbanError).code).toBe("last_column");
      }
      expect(getBoard().columns).toHaveLength(1);
    }));

  it("rejects invalid title or description length", () =>
    withKanbanTestDb(() => {
      const board = getBoard();
      const columnId = board.columns[0]!.id;

      for (const title of ["", "   ", "x".repeat(201)]) {
        expect(() => createCard(user, columnId, title)).toThrow(KanbanError);
      }
      expect(() => createCard(user, columnId, "ok", "d".repeat(2001))).toThrow(KanbanError);
      const accepted = createCard(user, columnId, "ok", "d".repeat(2000));
      expect(accepted.description).toHaveLength(2000);
      expect(() => createColumn(user, "")).toThrow(KanbanError);
    }));

  it("deletes card and closes position gap", () =>
    withKanbanTestDb(() => {
      const columnId = getBoard().columns[0]!.id;
      const a = createCard(user, columnId, "A");
      createCard(user, columnId, "B");
      createCard(user, columnId, "C");
      deleteCard(user, a.id);
      expect(getBoard().columns[0]!.cards.map((card) => ({ title: card.title, position: card.position }))).toEqual([
        { title: "B", position: 0 },
        { title: "C", position: 1 }
      ]);
    }));

  it("not found for unknown column or card", () =>
    withKanbanTestDb(() => {
      getBoard();
      try {
        renameColumn(user, "missing-col", "X");
        expect.unreachable();
      } catch (error) {
        expect((error as KanbanError).code).toBe("not_found");
      }
      try {
        updateCard(user, "missing-card", { title: "X" });
        expect.unreachable();
      } catch (error) {
        expect((error as KanbanError).code).toBe("not_found");
      }
    }));

  it("SSE skips originating clientId", () =>
    withKanbanTestDb(() => {
      getBoard();
      const seen: string[] = [];
      const unsubA = subscribeKanban("client-a", () => seen.push("a"));
      const unsubB = subscribeKanban("client-b", () => seen.push("b"));

      createColumn({ source: "user", clientId: "client-a" }, "Extra");
      expect(seen).toEqual(["b"]);

      createColumn(AGENT_ACTOR, "Agente");
      expect(seen).toEqual(["b", "a", "b"]);

      unsubA();
      unsubB();
    }));
});

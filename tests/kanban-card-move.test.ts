import { describe, expect, it } from "vitest";
import { moveCardInBoard } from "@/modules/kanban/lib/card-move";
import type { KanbanBoard } from "@/modules/kanban/lib/kanban-service";

function boardOf(columns: Record<string, string[]>): KanbanBoard {
  return {
    columns: Object.entries(columns).map(([columnId, cardIds], position) => ({
      id: columnId,
      name: columnId,
      position,
      createdAt: 1,
      updatedAt: 1,
      cards: cardIds.map((id, index) => ({
        id,
        columnId,
        title: id,
        description: "",
        position: index,
        createdAt: 1,
        updatedAt: 1
      }))
    }))
  };
}

function layout(board: KanbanBoard): Record<string, string[]> {
  return Object.fromEntries(
    board.columns.map((column) => [
      column.id,
      column.cards.map((card) => `${card.id}@${card.columnId}:${card.position}`)
    ])
  );
}

describe("moveCardInBoard", () => {
  it("moves a card down inside its column and renumbers", () => {
    const next = moveCardInBoard(boardOf({ A: ["a", "b", "c"] }), "a", "A", 2);
    expect(layout(next!)).toEqual({ A: ["b@A:0", "c@A:1", "a@A:2"] });
  });

  it("moves a card up inside its column", () => {
    const next = moveCardInBoard(boardOf({ A: ["a", "b", "c"] }), "c", "A", 0);
    expect(layout(next!)).toEqual({ A: ["c@A:0", "a@A:1", "b@A:2"] });
  });

  it("clamps a same-column position to the end, like a drop on the column body", () => {
    const next = moveCardInBoard(boardOf({ A: ["a", "b", "c"] }), "a", "A", 3);
    expect(layout(next!)).toEqual({ A: ["b@A:0", "c@A:1", "a@A:2"] });
  });

  it("moves a card to another column, closing the gap and opening a slot", () => {
    const next = moveCardInBoard(boardOf({ A: ["a", "b", "c"], B: ["x", "y"] }), "a", "B", 1);
    expect(layout(next!)).toEqual({ A: ["b@A:0", "c@A:1"], B: ["x@B:0", "a@B:1", "y@B:2"] });
  });

  it("clamps a cross-column position to the end of the target", () => {
    const next = moveCardInBoard(boardOf({ A: ["a"], B: ["x"], C: [] }), "a", "B", 99);
    expect(layout(next!)).toEqual({ A: [], B: ["x@B:0", "a@B:1"], C: [] });
  });

  it("moves into an empty column", () => {
    const next = moveCardInBoard(boardOf({ A: ["a", "b"], B: [] }), "b", "B", 0);
    expect(layout(next!)).toEqual({ A: ["a@A:0"], B: ["b@B:0"] });
  });

  it("returns null when the card would not change place", () => {
    const board = boardOf({ A: ["a", "b"], B: [] });
    expect(moveCardInBoard(board, "a", "A", 0)).toBeNull();
    expect(moveCardInBoard(board, "b", "A", 1)).toBeNull();
    expect(moveCardInBoard(board, "b", "A", 2)).toBeNull();
  });

  it("returns null for unknown ids or an invalid position", () => {
    const board = boardOf({ A: ["a"], B: [] });
    expect(moveCardInBoard(board, "nope", "B", 0)).toBeNull();
    expect(moveCardInBoard(board, "a", "nope", 0)).toBeNull();
    expect(moveCardInBoard(board, "a", "B", -1)).toBeNull();
    expect(moveCardInBoard(board, "a", "B", 0.5)).toBeNull();
  });

  it("does not mutate the input board and keeps untouched columns by reference", () => {
    const board = boardOf({ A: ["a", "b"], B: ["x"], C: ["z"] });
    const snapshot = JSON.stringify(board);
    const next = moveCardInBoard(board, "a", "B", 0)!;
    expect(JSON.stringify(board)).toBe(snapshot);
    expect(next.columns[2]).toBe(board.columns[2]);
  });
});

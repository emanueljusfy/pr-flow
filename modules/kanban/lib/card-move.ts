import type { KanbanBoard, KanbanCard } from "@/modules/kanban/lib/kanban-service";

/**
 * Returns the board as it will look after the server's `moveCard(id, columnId, position)`,
 * without mutating `board`. Mirrors the ordering rules in `kanban-service.ts`:
 *
 * - same column: the card is taken out, re-inserted at `min(position, remaining)` and the
 *   whole column is renumbered 0..n-1;
 * - other column: cards after it in the source column shift by -1, `position` is clamped to
 *   the target's card count, target cards at or after it shift by +1.
 *
 * Returns null when there is nothing to send: unknown card or column, invalid position, or
 * the card would stay exactly where it is.
 */
export function moveCardInBoard(
  board: KanbanBoard,
  cardId: string,
  targetColumnId: string,
  position: number
): KanbanBoard | null {
  if (!Number.isInteger(position) || position < 0) {
    return null;
  }
  const source = board.columns.find((column) => column.cards.some((card) => card.id === cardId));
  const target = board.columns.find((column) => column.id === targetColumnId);
  if (!source || !target) {
    return null;
  }
  const from = source.cards.findIndex((card) => card.id === cardId);
  const card = source.cards[from];

  if (source.id === target.id) {
    const remaining = source.cards.filter((item) => item.id !== cardId);
    const insertAt = Math.min(position, remaining.length);
    if (insertAt === from) {
      return null;
    }
    remaining.splice(insertAt, 0, card);
    const cards = remaining.map((item, index) => (item.position === index ? item : { ...item, position: index }));
    return replaceColumnCards(board, new Map([[source.id, cards]]));
  }

  const sourceCards = source.cards
    .filter((item) => item.id !== cardId)
    .map((item) => (item.position > card.position ? { ...item, position: item.position - 1 } : item));

  const insertAt = Math.min(position, target.cards.length);
  const before: KanbanCard[] = [];
  const after: KanbanCard[] = [];
  for (const item of target.cards) {
    if (item.position >= insertAt) {
      after.push({ ...item, position: item.position + 1 });
    } else {
      before.push(item);
    }
  }
  const targetCards = [...before, { ...card, columnId: target.id, position: insertAt }, ...after];

  return replaceColumnCards(
    board,
    new Map([
      [source.id, sourceCards],
      [target.id, targetCards]
    ])
  );
}

function replaceColumnCards(board: KanbanBoard, cardsByColumnId: Map<string, KanbanCard[]>): KanbanBoard {
  return {
    columns: board.columns.map((column) => {
      const cards = cardsByColumnId.get(column.id);
      return cards ? { ...column, cards } : column;
    })
  };
}

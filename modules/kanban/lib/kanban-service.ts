import { randomUUID } from "node:crypto";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  KANBAN_MAX_DESCRIPTION,
  KANBAN_MAX_TITLE,
  kanbanDescriptionSchema,
  kanbanTitleSchema
} from "@/modules/kanban/lib/validation";
import {
  countCardsInColumn,
  countColumns,
  deleteCardRow,
  deleteColumnRow,
  getCard,
  getColumn,
  inTransaction,
  insertCard,
  insertColumn,
  listCards,
  listColumns,
  shiftCardPositionsFrom,
  shiftColumnPositionsFrom,
  updateCardFields,
  updateCardPlacement,
  updateColumnName,
  updateColumnPosition,
  type KanbanCardRow,
  type KanbanColumnRow,
  type KanbanDb
} from "@/modules/kanban/lib/repository";

export type KanbanActor = { source: "agent"; clientId: null } | { source: "user"; clientId: string };

export const AGENT_ACTOR: KanbanActor = { source: "agent", clientId: null };

export type KanbanErrorCode =
  | "not_found"
  | "invalid_body"
  | "column_not_empty"
  | "last_column";

export class KanbanError extends Error {
  readonly code: KanbanErrorCode;

  constructor(code: KanbanErrorCode, message: string) {
    super(message);
    this.name = "KanbanError";
    this.code = code;
  }
}

export type KanbanCard = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  position: number;
  createdAt: number;
  updatedAt: number;
};

export type KanbanColumn = {
  id: string;
  name: string;
  position: number;
  createdAt: number;
  updatedAt: number;
  cards: KanbanCard[];
};

export type KanbanBoard = { columns: KanbanColumn[] };

export type KanbanEvent = {
  type: "board";
  source: "agent" | "user";
  sourceClientId: string | null;
};

type Subscriber = { clientId: string; listener: (event: KanbanEvent) => void };

const globalKey = "__prFlowKanbanSubscribers" as const;
type GlobalWithKanban = typeof globalThis & { [globalKey]?: Set<Subscriber> };

const SEED_COLUMNS = ["A fazer", "Fazendo", "Feito"] as const;

function subscribers(): Set<Subscriber> {
  const scope = globalThis as GlobalWithKanban;
  scope[globalKey] ??= new Set();
  return scope[globalKey];
}

/** Subscribes to board events not caused by `clientId`. */
export function subscribeKanban(clientId: string, listener: (event: KanbanEvent) => void): () => void {
  const subscriber: Subscriber = { clientId, listener };
  subscribers().add(subscriber);
  return () => {
    subscribers().delete(subscriber);
  };
}

function emit(event: KanbanEvent): void {
  for (const subscriber of subscribers()) {
    if (subscriber.clientId !== event.sourceClientId) {
      subscriber.listener(event);
    }
  }
}

function checkTitle(value: string, kind: "column" | "card"): string {
  const parsed = kanbanTitleSchema.safeParse(value);
  if (!parsed.success) {
    throw new KanbanError(
      "invalid_body",
      kind === "column"
        ? ptBR.kanban.errors.columnNameInvalid(KANBAN_MAX_TITLE)
        : ptBR.kanban.errors.cardTitleInvalid(KANBAN_MAX_TITLE)
    );
  }
  return parsed.data;
}

function checkDescription(value: string | undefined): string {
  if (value === undefined) {
    return "";
  }
  const parsed = kanbanDescriptionSchema.safeParse(value);
  if (!parsed.success) {
    throw new KanbanError("invalid_body", ptBR.kanban.errors.descriptionInvalid(KANBAN_MAX_DESCRIPTION));
  }
  return parsed.data;
}

function mapCard(row: KanbanCardRow): KanbanCard {
  return {
    id: row.id,
    columnId: row.columnId,
    title: row.title,
    description: row.description,
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function mapColumn(row: KanbanColumnRow, cards: KanbanCardRow[]): KanbanColumn {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    cards: cards
      .filter((card) => card.columnId === row.id)
      .sort((a, b) => a.position - b.position)
      .map(mapCard)
  };
}

function loadBoard(db: KanbanDb): KanbanBoard {
  const columns = listColumns(db);
  const cards = listCards(db);
  return { columns: columns.map((column) => mapColumn(column, cards)) };
}

function seedIfEmpty(db: KanbanDb): void {
  if (countColumns(db) > 0) {
    return;
  }
  const now = Date.now();
  SEED_COLUMNS.forEach((name, position) => {
    insertColumn(db, {
      id: randomUUID(),
      name,
      position,
      createdAt: now,
      updatedAt: now
    });
  });
}

function notify(actor: KanbanActor): void {
  emit({ type: "board", source: actor.source, sourceClientId: actor.clientId });
}

export function getBoard(): KanbanBoard {
  return inTransaction((db) => {
    seedIfEmpty(db);
    return loadBoard(db);
  });
}

export function createColumn(
  actor: KanbanActor,
  name: string,
  position?: number
): KanbanColumn {
  const trimmed = checkTitle(name, "column");
  const column = inTransaction((db) => {
    seedIfEmpty(db);
    const columns = listColumns(db);
    const now = Date.now();
    const insertAt = position === undefined ? columns.length : Math.min(position, columns.length);
    shiftColumnPositionsFrom(db, insertAt, 1, now);
    const row: KanbanColumnRow = {
      id: randomUUID(),
      name: trimmed,
      position: insertAt,
      createdAt: now,
      updatedAt: now
    };
    insertColumn(db, row);
    return mapColumn(row, []);
  });
  notify(actor);
  return column;
}

export function renameColumn(actor: KanbanActor, id: string, name: string): KanbanColumn {
  const trimmed = checkTitle(name, "column");
  const column = inTransaction((db) => {
    const existing = getColumn(db, id);
    if (!existing) {
      throw new KanbanError("not_found", ptBR.kanban.errors.columnNotFound(id));
    }
    const now = Date.now();
    updateColumnName(db, id, trimmed, now);
    const cards = listCards(db, id);
    return mapColumn({ ...existing, name: trimmed, updatedAt: now }, cards);
  });
  notify(actor);
  return column;
}

export function reorderColumns(actor: KanbanActor, columnIds: string[]): KanbanBoard {
  const board = inTransaction((db) => {
    seedIfEmpty(db);
    const columns = listColumns(db);
    if (columnIds.length !== columns.length) {
      throw new KanbanError("invalid_body", ptBR.kanban.errors.columnOrderInvalid);
    }
    const byId = new Map(columns.map((column) => [column.id, column]));
    const seen = new Set<string>();
    for (const id of columnIds) {
      if (!byId.has(id) || seen.has(id)) {
        throw new KanbanError("invalid_body", ptBR.kanban.errors.columnOrderInvalid);
      }
      seen.add(id);
    }
    const now = Date.now();
    columnIds.forEach((id, position) => {
      updateColumnPosition(db, id, position, now);
    });
    return loadBoard(db);
  });
  notify(actor);
  return board;
}

export function deleteColumn(actor: KanbanActor, id: string): void {
  inTransaction((db) => {
    const existing = getColumn(db, id);
    if (!existing) {
      throw new KanbanError("not_found", ptBR.kanban.errors.columnNotFound(id));
    }
    if (countColumns(db) <= 1) {
      throw new KanbanError("last_column", ptBR.kanban.errors.lastColumn);
    }
    if (countCardsInColumn(db, id) > 0) {
      throw new KanbanError("column_not_empty", ptBR.kanban.errors.columnNotEmpty);
    }
    const now = Date.now();
    deleteColumnRow(db, id);
    shiftColumnPositionsFrom(db, existing.position + 1, -1, now);
  });
  notify(actor);
}

export function createCard(
  actor: KanbanActor,
  columnId: string,
  title: string,
  description?: string,
  position?: number
): KanbanCard {
  const trimmedTitle = checkTitle(title, "card");
  const trimmedDescription = checkDescription(description);
  const card = inTransaction((db) => {
    seedIfEmpty(db);
    const column = getColumn(db, columnId);
    if (!column) {
      throw new KanbanError("not_found", ptBR.kanban.errors.columnNotFound(columnId));
    }
    const cards = listCards(db, columnId);
    const now = Date.now();
    const insertAt = position === undefined ? cards.length : Math.min(position, cards.length);
    shiftCardPositionsFrom(db, columnId, insertAt, 1, now);
    const row: KanbanCardRow = {
      id: randomUUID(),
      columnId,
      title: trimmedTitle,
      description: trimmedDescription,
      position: insertAt,
      createdAt: now,
      updatedAt: now
    };
    insertCard(db, row);
    return mapCard(row);
  });
  notify(actor);
  return card;
}

export function updateCard(
  actor: KanbanActor,
  id: string,
  fields: { title?: string; description?: string }
): KanbanCard {
  const title = fields.title === undefined ? undefined : checkTitle(fields.title, "card");
  const description =
    fields.description === undefined ? undefined : checkDescription(fields.description);
  const card = inTransaction((db) => {
    const existing = getCard(db, id);
    if (!existing) {
      throw new KanbanError("not_found", ptBR.kanban.errors.cardNotFound(id));
    }
    const now = Date.now();
    const next = {
      title: title ?? existing.title,
      description: description ?? existing.description
    };
    updateCardFields(db, id, next, now);
    return mapCard({ ...existing, ...next, updatedAt: now });
  });
  notify(actor);
  return card;
}

export function moveCard(actor: KanbanActor, id: string, columnId: string, position: number): KanbanCard {
  if (!Number.isInteger(position) || position < 0) {
    throw new KanbanError("invalid_body", ptBR.kanban.errors.invalidBody("position must be >= 0"));
  }
  const card = inTransaction((db) => {
    const existing = getCard(db, id);
    if (!existing) {
      throw new KanbanError("not_found", ptBR.kanban.errors.cardNotFound(id));
    }
    const target = getColumn(db, columnId);
    if (!target) {
      throw new KanbanError("not_found", ptBR.kanban.errors.columnNotFound(columnId));
    }
    const now = Date.now();

    if (existing.columnId === columnId) {
      const ordered = listCards(db, columnId).map((row) => row.id);
      const from = ordered.indexOf(id);
      ordered.splice(from, 1);
      const insertAt = Math.min(position, ordered.length);
      ordered.splice(insertAt, 0, id);
      ordered.forEach((cardId, index) => {
        updateCardPlacement(db, cardId, columnId, index, now);
      });
      return mapCard({ ...existing, columnId, position: insertAt, updatedAt: now });
    }

    shiftCardPositionsFrom(db, existing.columnId, existing.position + 1, -1, now);
    const targetCount = listCards(db, columnId).length;
    const insertAt = Math.min(position, targetCount);
    shiftCardPositionsFrom(db, columnId, insertAt, 1, now);
    updateCardPlacement(db, id, columnId, insertAt, now);
    return mapCard({ ...existing, columnId, position: insertAt, updatedAt: now });
  });
  notify(actor);
  return card;
}

export function deleteCard(actor: KanbanActor, id: string): void {
  inTransaction((db) => {
    const existing = getCard(db, id);
    if (!existing) {
      throw new KanbanError("not_found", ptBR.kanban.errors.cardNotFound(id));
    }
    const now = Date.now();
    deleteCardRow(db, id);
    shiftCardPositionsFrom(db, existing.columnId, existing.position + 1, -1, now);
  });
  notify(actor);
}

/** Test helper: clear in-process subscribers between cases when needed. */
export function clearKanbanSubscribersForTests(): void {
  subscribers().clear();
}

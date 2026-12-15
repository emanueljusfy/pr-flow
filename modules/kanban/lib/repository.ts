import { and, asc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/modules/db/lib/db";
import { kanbanCards, kanbanColumns } from "@/modules/kanban/lib/schema";

type Db = ReturnType<typeof getDb>;
export type KanbanDb = Pick<Db, "select" | "insert" | "update" | "delete">;

export type KanbanColumnRow = {
  id: string;
  name: string;
  position: number;
  createdAt: number;
  updatedAt: number;
};

export type KanbanCardRow = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  position: number;
  createdAt: number;
  updatedAt: number;
};

export function inTransaction<T>(run: (tx: KanbanDb) => T): T {
  return getDb().transaction((tx) => run(tx as unknown as KanbanDb));
}

export function readDb(): KanbanDb {
  return getDb();
}

export function listColumns(db: KanbanDb): KanbanColumnRow[] {
  return db.select().from(kanbanColumns).orderBy(asc(kanbanColumns.position)).all();
}

export function getColumn(db: KanbanDb, id: string): KanbanColumnRow | undefined {
  return db.select().from(kanbanColumns).where(eq(kanbanColumns.id, id)).get();
}

export function countColumns(db: KanbanDb): number {
  const row = db.select({ count: sql<number>`count(*)` }).from(kanbanColumns).get();
  return Number(row?.count ?? 0);
}

export function insertColumn(db: KanbanDb, row: KanbanColumnRow): void {
  db.insert(kanbanColumns).values(row).run();
}

export function updateColumnName(db: KanbanDb, id: string, name: string, now: number): void {
  db.update(kanbanColumns).set({ name, updatedAt: now }).where(eq(kanbanColumns.id, id)).run();
}

export function updateColumnPosition(db: KanbanDb, id: string, position: number, now: number): void {
  db.update(kanbanColumns).set({ position, updatedAt: now }).where(eq(kanbanColumns.id, id)).run();
}

export function deleteColumnRow(db: KanbanDb, id: string): void {
  db.delete(kanbanColumns).where(eq(kanbanColumns.id, id)).run();
}

export function shiftColumnPositionsFrom(db: KanbanDb, fromPosition: number, delta: number, now: number): void {
  db.update(kanbanColumns)
    .set({ position: sql`${kanbanColumns.position} + ${delta}`, updatedAt: now })
    .where(gte(kanbanColumns.position, fromPosition))
    .run();
}

export function listCards(db: KanbanDb, columnId?: string): KanbanCardRow[] {
  const query = db.select().from(kanbanCards).orderBy(asc(kanbanCards.position));
  if (columnId) {
    return query.where(eq(kanbanCards.columnId, columnId)).all();
  }
  return query.all();
}

export function getCard(db: KanbanDb, id: string): KanbanCardRow | undefined {
  return db.select().from(kanbanCards).where(eq(kanbanCards.id, id)).get();
}

export function countCardsInColumn(db: KanbanDb, columnId: string): number {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(kanbanCards)
    .where(eq(kanbanCards.columnId, columnId))
    .get();
  return Number(row?.count ?? 0);
}

export function insertCard(db: KanbanDb, row: KanbanCardRow): void {
  db.insert(kanbanCards).values(row).run();
}

export function updateCardFields(
  db: KanbanDb,
  id: string,
  fields: { title?: string; description?: string },
  now: number
): void {
  db.update(kanbanCards)
    .set({ ...fields, updatedAt: now })
    .where(eq(kanbanCards.id, id))
    .run();
}

export function updateCardPlacement(
  db: KanbanDb,
  id: string,
  columnId: string,
  position: number,
  now: number
): void {
  db.update(kanbanCards)
    .set({ columnId, position, updatedAt: now })
    .where(eq(kanbanCards.id, id))
    .run();
}

export function deleteCardRow(db: KanbanDb, id: string): void {
  db.delete(kanbanCards).where(eq(kanbanCards.id, id)).run();
}

export function shiftCardPositionsFrom(
  db: KanbanDb,
  columnId: string,
  fromPosition: number,
  delta: number,
  now: number
): void {
  db.update(kanbanCards)
    .set({ position: sql`${kanbanCards.position} + ${delta}`, updatedAt: now })
    .where(and(eq(kanbanCards.columnId, columnId), gte(kanbanCards.position, fromPosition)))
    .run();
}

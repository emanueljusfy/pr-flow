import { asc, eq } from "drizzle-orm";
import { getDb } from "@/modules/db/lib/db";
import {
  parseReviewAuthorsJson,
  serializeReviewAuthors,
  type RepositoryActions
} from "@/modules/prs/lib/repository-actions";
import {
  monitoredRepositories,
  type MonitoredRepositoryInsert,
  type MonitoredRepositoryRow
} from "@/modules/prs/lib/schema";

export type MonitoredRepositoryRecord = {
  id: string;
  repository: string;
  defaultBranch: string;
  sortOrder: number;
  monitorEnabled: boolean;
  careEnabled: boolean;
  reviewAuthors: string[] | null;
  createdAt: Date;
  updatedAt: Date;
};

function toRecord(row: MonitoredRepositoryRow): MonitoredRepositoryRecord {
  return {
    id: row.id,
    repository: row.repository,
    defaultBranch: row.defaultBranch,
    sortOrder: row.sortOrder,
    monitorEnabled: Boolean(row.monitorEnabled),
    careEnabled: Boolean(row.careEnabled),
    reviewAuthors: parseReviewAuthorsJson(row.reviewAuthors),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export async function countMonitoredRepositories(): Promise<number> {
  const db = getDb();
  const rows = await db.select({ id: monitoredRepositories.id }).from(monitoredRepositories);
  return rows.length;
}

export async function listMonitoredRepositories(): Promise<MonitoredRepositoryRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(monitoredRepositories)
    .orderBy(asc(monitoredRepositories.sortOrder), asc(monitoredRepositories.repository));

  return rows.map(toRecord);
}

export async function listMonitoredRepositorySlugs(): Promise<string[]> {
  const rows = await listMonitoredRepositories();
  return rows.map((row) => row.repository);
}

export async function getMonitoredRepositoryBySlug(
  repository: string
): Promise<MonitoredRepositoryRecord | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(monitoredRepositories)
    .where(eq(monitoredRepositories.repository, repository))
    .limit(1);

  const row = rows[0];
  return row ? toRecord(row) : null;
}

export async function getMonitoredRepositoryById(
  id: string
): Promise<MonitoredRepositoryRecord | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(monitoredRepositories)
    .where(eq(monitoredRepositories.id, id))
    .limit(1);

  const row = rows[0];
  return row ? toRecord(row) : null;
}

export type InsertMonitoredRepositoryInput = Pick<
  MonitoredRepositoryInsert,
  "repository" | "defaultBranch" | "sortOrder"
> &
  Partial<RepositoryActions>;

export async function insertMonitoredRepository(
  input: InsertMonitoredRepositoryInput
): Promise<MonitoredRepositoryRecord> {
  const db = getDb();
  const now = new Date();
  const rows = await db
    .insert(monitoredRepositories)
    .values({
      repository: input.repository,
      defaultBranch: input.defaultBranch,
      sortOrder: input.sortOrder ?? 0,
      monitorEnabled: input.monitorEnabled ?? false,
      careEnabled: input.careEnabled ?? false,
      reviewAuthors: serializeReviewAuthors(input.reviewAuthors ?? null),
      createdAt: now,
      updatedAt: now
    })
    .returning();

  return toRecord(rows[0]!);
}

export async function updateMonitoredRepository(
  id: string,
  input: Partial<
    Pick<MonitoredRepositoryInsert, "repository" | "defaultBranch" | "sortOrder"> & {
      monitorEnabled: boolean;
      careEnabled: boolean;
      reviewAuthors: string[] | null;
    }
  >
): Promise<MonitoredRepositoryRecord | null> {
  const db = getDb();
  const now = new Date();
  const patch: Record<string, unknown> = { updatedAt: now };
  if (input.repository !== undefined) {
    patch.repository = input.repository;
  }
  if (input.defaultBranch !== undefined) {
    patch.defaultBranch = input.defaultBranch;
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  if (input.monitorEnabled !== undefined) {
    patch.monitorEnabled = input.monitorEnabled;
  }
  if (input.careEnabled !== undefined) {
    patch.careEnabled = input.careEnabled;
  }
  if (input.reviewAuthors !== undefined) {
    patch.reviewAuthors = serializeReviewAuthors(input.reviewAuthors);
  }

  const rows = await db
    .update(monitoredRepositories)
    .set(patch)
    .where(eq(monitoredRepositories.id, id))
    .returning();

  const row = rows[0];
  return row ? toRecord(row) : null;
}

export async function deleteMonitoredRepository(id: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(monitoredRepositories)
    .where(eq(monitoredRepositories.id, id))
    .returning({ id: monitoredRepositories.id });

  return rows.length > 0;
}

export async function deleteMonitoredRepositoryBySlug(repository: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(monitoredRepositories)
    .where(eq(monitoredRepositories.repository, repository))
    .returning({ id: monitoredRepositories.id });

  return rows.length > 0;
}

export async function insertMonitoredRepositoriesBatch(
  items: Array<InsertMonitoredRepositoryInput>
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const db = getDb();
  const now = new Date();

  await db.insert(monitoredRepositories).values(
    items.map((item, index) => ({
      repository: item.repository,
      defaultBranch: item.defaultBranch,
      sortOrder: item.sortOrder ?? index,
      monitorEnabled: item.monitorEnabled ?? true,
      careEnabled: item.careEnabled ?? false,
      reviewAuthors: serializeReviewAuthors(item.reviewAuthors ?? null),
      createdAt: now,
      updatedAt: now
    }))
  );
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearKanbanSubscribersForTests } from "@/modules/kanban/lib/kanban-service";

/** Runs `fn` against a fresh SQLite file; restores `DATABASE_URL` and removes the file afterwards. */
export async function withKanbanTestDb<T>(fn: () => Promise<T> | T): Promise<T> {
  const previous = process.env.DATABASE_URL;
  const file = path.join(
    os.tmpdir(),
    `pr-flow-kanban-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`
  );
  process.env.DATABASE_URL = `file:${file}`;

  const { closeDb } = await import("@/modules/db/lib/db");
  await closeDb();
  clearKanbanSubscribersForTests();

  try {
    return await fn();
  } finally {
    clearKanbanSubscribersForTests();
    await closeDb();
    if (previous === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = previous;
    }
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.unlinkSync(file + suffix);
      } catch {
        // ignore
      }
    }
  }
}

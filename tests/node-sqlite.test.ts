import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openNodeSqlite, type NodeSqliteClient } from "@/modules/db/lib/node-sqlite";

describe("openNodeSqlite", () => {
  const file = path.join(os.tmpdir(), `pr-flow-node-sqlite-${process.pid}-${Date.now()}.sqlite`);
  const clients: NodeSqliteClient[] = [];

  function open(): NodeSqliteClient {
    const client = openNodeSqlite(file);
    clients.push(client);
    return client;
  }

  afterEach(() => {
    for (const client of clients.splice(0)) {
      client.close();
    }
    for (const suffix of ["", "-wal", "-shm"]) {
      fs.rmSync(file + suffix, { force: true });
    }
  });

  it("opens in WAL mode with synchronous NORMAL", () => {
    const client = open();

    expect(client.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    // 1 = NORMAL (the SQLite default, FULL, is 2).
    expect(client.prepare("PRAGMA synchronous").get()).toEqual({ synchronous: 1 });
    expect(client.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  });

  it("commits the transaction and rolls back when the callback throws", () => {
    const client = open();
    client.exec("CREATE TABLE t (v integer)");

    client.transaction(() => client.exec("INSERT INTO t VALUES (1)")).deferred(undefined);
    expect(() =>
      client
        .transaction(() => {
          client.exec("INSERT INTO t VALUES (2)");
          throw new Error("boom");
        })
        .immediate(undefined)
    ).toThrow("boom");

    expect(client.prepare("SELECT v FROM t").all()).toEqual([{ v: 1 }]);
  });

  it("takes the write lock up front in an immediate transaction", () => {
    const writer = open();
    writer.exec("CREATE TABLE t (v integer)");
    const other = open();
    other.exec("PRAGMA busy_timeout = 0");

    writer
      .transaction(() => {
        expect(() => other.exec("INSERT INTO t VALUES (1)")).toThrow(/locked/);
      })
      .immediate(undefined);

    other.exec("INSERT INTO t VALUES (2)");
    expect(writer.prepare("SELECT v FROM t").all()).toEqual([{ v: 2 }]);
  });
});

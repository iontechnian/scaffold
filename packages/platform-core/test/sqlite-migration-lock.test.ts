// The SQLite migration lock (decisions.md D25): `begin immediate`, committed on release.
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Kysely, sql } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, migrateToLatest, ScaffoldError, type MigrationSource } from "../src/index.js";
import { LockingSqliteDialect, sqlitePassRolledBack } from "../src/db/sqlite-migration-lock.js";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** A scratch SQLite file in a temp directory removed after the test. */
function scratchFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "scaffold-lock-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "test.db");
}

/**
 * A `LockingSqliteDialect` handle on `path` whose better-sqlite3 database fails to prepare a
 * `rollback` while `failRollback()` says so, as a rollback failing on a broken connection would, and
 * any query `failQuery` returns true for. Left in SQLite's default rollback-journal mode, unlike
 * `createDatabase`'s WAL.
 */
function lockingHandle(
  path: string,
  failRollback: () => boolean = () => false,
  failQuery: (query: string) => boolean = () => false,
): { db: Kysely<any>; raw: Database.Database } {
  const raw = new Database(path);
  const database = new Proxy(raw, {
    get(target, prop) {
      if (prop === "prepare") {
        return (query: string) => {
          if (/^\s*rollback\b/i.test(query) && failRollback()) throw new Error("rollback failed (simulated)");
          if (failQuery(query)) throw new Error(`query failed (simulated): ${query}`);
          return target.prepare(query);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const db = new Kysely<any>({ dialect: new LockingSqliteDialect({ database }) });
  cleanups.push(() => db.destroy());
  return { db, raw };
}

async function tables(db: Kysely<any>): Promise<string[]> {
  return (await sql<{ name: string }>`select name from sqlite_master where type = 'table'`.execute(db)).rows.map((r) => r.name);
}

/** A source whose first migration creates a table and whose second one fails after `before()`. */
function failingSource(before: () => void = () => {}): MigrationSource {
  return {
    name: "notes",
    migrations: {
      "notes/0001_notes": { up: (d) => d.schema.createTable("notes").addColumn("id", "text").execute() },
      "notes/0002_broken": {
        up: async () => {
          before();
          throw new Error("migration failed (simulated)");
        },
      },
    },
  };
}

describe("LockingSqliteDialect", () => {
  it("commits on release, and throws when a pass that succeeded finds SQLite has already rolled it back", async () => {
    const db = await createDatabase<any>({ driver: "sqlite", path: ":memory:" });
    try {
      const adapter = db.getExecutor().adapter;
      await adapter.acquireMigrationLock(db, {} as never);
      await sql`create table kept (id text)`.execute(db);
      await adapter.releaseMigrationLock(db, {} as never);
      expect((await sql<{ n: number }>`select count(*) as n from kept`.execute(db)).rows[0]!.n).toBe(0);
      expect(sqlitePassRolledBack(db)).toBe(false);

      // As after SQLITE_FULL or an I/O error whose error didn't reach the migration: the transaction
      // is gone before the Migrator releases, so the pass's recorded names were discarded.
      await adapter.acquireMigrationLock(db, {} as never);
      await sql`create table lost (id text)`.execute(db);
      await sql`rollback`.execute(db);
      await expect(adapter.releaseMigrationLock(db, {} as never)).rejects.toThrow(/already ended its transaction/);
      expect(sqlitePassRolledBack(db)).toBe(true);
      expect(await tables(db)).not.toContain("lost");
    } finally {
      await db.destroy();
    }
  });

  it("rolls back and rethrows when the commit fails, so no transaction stays open", async () => {
    const db = await createDatabase<any>({ driver: "sqlite", path: ":memory:" });
    try {
      const adapter = db.getExecutor().adapter;
      await adapter.acquireMigrationLock(db, {} as never);
      // A deferred foreign key is checked at COMMIT, which then fails and leaves the transaction open.
      await sql`create table parent (id text primary key)`.execute(db);
      await sql`create table child (id text, parent_id text references parent (id) deferrable initially deferred)`.execute(db);
      await sql`insert into child values ('c', 'missing')`.execute(db);
      await expect(adapter.releaseMigrationLock(db, {} as never)).rejects.toThrow(/FOREIGN KEY/);

      const tables = await sql<{ name: string }>`select name from sqlite_master where type = 'table'`.execute(db);
      expect(tables.rows.map((r) => r.name)).not.toContain("child"); // rolled back, not left pending
      await db.transaction().execute(async (trx) => {
        await sql`select 1`.execute(trx); // a new transaction can start on the connection
      });
    } finally {
      await db.destroy();
    }
  });

  it("lets an app transaction's own error surface when SQLite has already ended the transaction", async () => {
    const db = await createDatabase<any>({ driver: "sqlite", path: ":memory:" });
    try {
      // As after SQLITE_FULL or an I/O error outside a migration: SQLite has rolled back by itself,
      // so Kysely's rollback must not replace the error with "no transaction is active".
      const failing = db.transaction().execute(async (trx) => {
        await sql`rollback`.execute(trx);
        throw new Error("disk full (simulated)");
      });
      await expect(failing).rejects.toThrow("disk full (simulated)");
      await db.transaction().execute(async (trx) => {
        await sql`select 1`.execute(trx);
      });
    } finally {
      await db.destroy();
    }
  });

  it("reports a failed migration's error, not the rollback's, and doesn't commit the failed pass", async () => {
    let failing = false;
    const { db } = lockingHandle(scratchFile(), () => {
      if (!failing) return false;
      failing = false; // only the driver's rollback fails; the lock's release then rolls back
      return true;
    });
    const err = await migrateToLatest(db, [failingSource(() => (failing = true))]).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).message).toContain("migration failed (simulated)");
    expect((err as ScaffoldError).message).not.toContain("rollback failed");
    expect((err as ScaffoldError).details).not.toHaveProperty("handle_open");
    expect(await tables(db)).not.toContain("notes"); // rolled back by the release, not committed
    await db.transaction().execute(async (trx) => {
      await sql`select 1`.execute(trx); // nothing left open on the connection
    });
  });

  it("reports a migration's error that comes with SQLite's own rollback, not the release's", async () => {
    const { db, raw } = lockingHandle(scratchFile());
    const source: MigrationSource = {
      name: "notes",
      migrations: {
        "notes/0001_notes": { up: (d) => d.schema.createTable("notes").addColumn("id", "text").execute() },
        "notes/0002_disk_full": {
          up: async (d) => {
            // As SQLITE_FULL or an I/O error does: SQLite ends the transaction itself, then the error
            // reaches the migration.
            await sql`rollback`.execute(d);
            throw new Error("database or disk is full (simulated)");
          },
        },
      },
    };
    const err = await migrateToLatest(db, [source]).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).message).toContain("database or disk is full (simulated)");
    expect((err as ScaffoldError).message).toContain("notes/0002_disk_full");
    expect((err as ScaffoldError).message).not.toContain("already ended its transaction");
    expect((err as ScaffoldError).details).not.toHaveProperty("handle_open");
    expect(sqlitePassRolledBack(db)).toBe(true);
    expect(raw.inTransaction).toBe(false);
    expect(await tables(db)).not.toContain("notes");
  });

  it("still reports the migration's error when every rollback fails, and says the handle is open", async () => {
    let failing = false;
    const { db, raw } = lockingHandle(scratchFile(), () => failing);
    const err = await migrateToLatest(db, [failingSource(() => (failing = true))]).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ScaffoldError);
    expect((err as ScaffoldError).message).toContain("migration failed (simulated)");
    expect((err as ScaffoldError).details).toMatchObject({ handle_open: true });
    expect(raw.inTransaction).toBe(true); // not committed: the pass stays uncommitted until the handle closes
    failing = false;
  });

  it("retries a commit that SQLite answers SQLITE_BUSY, so a fully run pass is kept", async () => {
    const path = scratchFile();
    const { db, raw } = lockingHandle(path);
    raw.pragma("busy_timeout = 5000");
    const reader = new Database(path);
    cleanups.push(() => reader.close());
    const adapter = db.getExecutor().adapter;

    await adapter.acquireMigrationLock(db, {} as never);
    await sql`create table kept (id text)`.execute(db);
    // In rollback-journal mode a reader's shared lock keeps the writer's COMMIT from taking the
    // exclusive lock, so SQLite answers SQLITE_BUSY and keeps the transaction open.
    reader.exec("begin");
    reader.prepare("select count(*) from sqlite_master").get();
    setTimeout(() => reader.exec("commit"), 200);
    const started = Date.now();
    await adapter.releaseMigrationLock(db, {} as never);

    expect(Date.now() - started).toBeGreaterThanOrEqual(150); // it waited for the reader
    expect(raw.inTransaction).toBe(false);
    expect(reader.prepare("select name from sqlite_master where name = 'kept'").get()).toBeTruthy();
    expect(raw.pragma("busy_timeout", { simple: true })).toBe(5000); // restored after the retries
  });

  it("gives up on a BUSY commit after a few seconds, rolls the pass back and reports it", async () => {
    const path = scratchFile();
    const { db, raw } = lockingHandle(path);
    const reader = new Database(path);
    cleanups.push(() => reader.close());
    const adapter = db.getExecutor().adapter;

    await adapter.acquireMigrationLock(db, {} as never);
    await sql`create table dropped (id text)`.execute(db);
    reader.exec("begin");
    reader.prepare("select count(*) from sqlite_master").get(); // held for longer than the retries
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    try {
      const release = adapter.releaseMigrationLock(db, {} as never).then(
        () => undefined,
        (e: unknown) => e,
      );
      await vi.advanceTimersByTimeAsync(4_000);
      expect(raw.inTransaction).toBe(true); // still retrying
      await vi.advanceTimersByTimeAsync(2_000);
      const err = await release;
      expect((err as { code?: string }).code).toMatch(/^SQLITE_BUSY/);
    } finally {
      vi.useRealTimers();
    }
    expect(raw.inTransaction).toBe(false); // rolled back, so the reader's lock no longer waits on it
    expect(sqlitePassRolledBack(db)).toBe(true);
    reader.exec("commit");
    expect(reader.prepare("select name from sqlite_master where name = 'dropped'").get()).toBeUndefined();
  });

  it("keeps a committed pass committed when restoring busy_timeout fails afterwards, and warns", async () => {
    const path = scratchFile();
    let committed = false;
    let restores = 0;
    const { db, raw } = lockingHandle(
      path,
      () => false,
      (query) => {
        if (/^\s*commit\b/i.test(query)) committed = true;
        const restoring = committed && /^\s*pragma busy_timeout = [1-9]/i.test(query);
        if (restoring) restores++;
        return restoring;
      },
    );
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    raw.pragma("busy_timeout = 5000");
    const adapter = db.getExecutor().adapter;

    await adapter.acquireMigrationLock(db, {} as never);
    await sql`create table kept (id text)`.execute(db);
    await expect(adapter.releaseMigrationLock(db, {} as never)).resolves.toBeUndefined();
    expect(committed).toBe(true);
    expect(raw.inTransaction).toBe(false);
    expect(sqlitePassRolledBack(db)).toBe(false);
    const other = new Database(path);
    cleanups.push(() => other.close());
    expect(other.prepare("select name from sqlite_master where name = 'kept'").get()).toBeTruthy();
    expect(restores).toBe(2); // tried once more before giving up
    expect(raw.pragma("busy_timeout", { simple: true })).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/busy_timeout to 5000 ms/);
    expect(warn.mock.calls[0]![1]).toMatchObject({ code: "SCAFFOLD_SQLITE_BUSY_TIMEOUT" });
  });

  it("restores busy_timeout when only the first try fails, without a warning", async () => {
    let committed = false;
    let restores = 0;
    const { db, raw } = lockingHandle(
      scratchFile(),
      () => false,
      (query) => {
        if (/^\s*commit\b/i.test(query)) committed = true;
        if (!(committed && /^\s*pragma busy_timeout = [1-9]/i.test(query))) return false;
        return ++restores === 1;
      },
    );
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    raw.pragma("busy_timeout = 5000");
    const adapter = db.getExecutor().adapter;

    await adapter.acquireMigrationLock(db, {} as never);
    await sql`create table kept (id text)`.execute(db);
    await adapter.releaseMigrationLock(db, {} as never);
    expect(restores).toBe(2);
    expect(raw.pragma("busy_timeout", { simple: true })).toBe(5000);
    expect(warn).not.toHaveBeenCalled();
  });
});

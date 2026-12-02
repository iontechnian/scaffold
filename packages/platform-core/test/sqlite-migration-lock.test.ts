// The SQLite migration lock (decisions.md D25): `begin immediate`, committed on release.
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Kysely, sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabase, migrateToLatest, ScaffoldError, type MigrationSource } from "../src/index.js";
import { LockingSqliteDialect } from "../src/db/sqlite-migration-lock.js";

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
 * `rollback` while `failRollback()` says so, as a rollback failing on a broken connection would.
 * Left in SQLite's default rollback-journal mode, unlike `createDatabase`'s WAL.
 */
function lockingHandle(path: string, failRollback: () => boolean = () => false): { db: Kysely<any>; raw: Database.Database } {
  const raw = new Database(path);
  const database = new Proxy(raw, {
    get(target, prop) {
      if (prop === "prepare") {
        return (query: string) => {
          if (/^\s*rollback\b/i.test(query) && failRollback()) throw new Error("rollback failed (simulated)");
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
  it("commits on release, and leaves an error to surface when SQLite has already rolled back", async () => {
    const db = await createDatabase<any>({ driver: "sqlite", path: ":memory:" });
    try {
      const adapter = db.getExecutor().adapter;
      await adapter.acquireMigrationLock(db, {} as never);
      await sql`create table kept (id text)`.execute(db);
      await adapter.releaseMigrationLock(db, {} as never);
      expect((await sql<{ n: number }>`select count(*) as n from kept`.execute(db)).rows[0]!.n).toBe(0);

      // As after SQLITE_FULL or an I/O error: the transaction is gone before the Migrator releases.
      await adapter.acquireMigrationLock(db, {} as never);
      await sql`rollback`.execute(db);
      await expect(adapter.releaseMigrationLock(db, {} as never)).resolves.toBeUndefined();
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
});

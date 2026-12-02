// The SQLite migration lock (decisions.md D25): `begin immediate`, committed on release.
import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { createDatabase } from "../src/index.js";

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
});

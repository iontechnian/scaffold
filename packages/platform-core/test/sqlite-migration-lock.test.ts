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
});

import { SqliteAdapter, SqliteDialect, sql, type DialectAdapter, type Kysely } from "kysely";

/** How long a migration waits for another connection's migration to finish (Postgres waits an hour). */
const LOCK_WAIT_MS = 10 * 60 * 1000;
const RETRY_MS = 20;

/**
 * Kysely's SQLite adapter takes no migration lock, since one Kysely instance has one connection.
 * But several processes (the HTTP server, stdio MCP servers, the admin CLI) open the same file, and
 * two of them migrating at once would both run `0001_initial`. This dialect makes the migration lock
 * a `begin immediate` transaction, SQLite's database-wide write lock, held from before the Migrator
 * reads the applied names until its last migration is recorded (decisions.md D25). Everything the
 * Migrator runs under the lock is inside that transaction, so it is committed as one unit when the
 * lock is released (as before, a failing migration's earlier statements are kept).
 */
export class LockingSqliteDialect extends SqliteDialect {
  override createAdapter(): DialectAdapter {
    return new LockingSqliteAdapter();
  }
}

class LockingSqliteAdapter extends SqliteAdapter {
  #locked = false;

  /**
   * Polls instead of letting `busy_timeout` wait: better-sqlite3 waits synchronously, which would
   * stall every other connection in the same process, including the one holding the lock.
   */
  override async acquireMigrationLock(db: Kysely<any>): Promise<void> {
    const { rows } = await sql<{ timeout: number }>`pragma busy_timeout`.execute(db);
    const timeout = Number(rows[0]?.timeout ?? 0);
    await sql`pragma busy_timeout = 0`.execute(db);
    try {
      const deadline = Date.now() + LOCK_WAIT_MS;
      for (;;) {
        try {
          await sql`begin immediate`.execute(db);
          this.#locked = true;
          return;
        } catch (err) {
          if ((err as { code?: string }).code !== "SQLITE_BUSY" || Date.now() > deadline) throw err;
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
    } finally {
      await sql.raw(`pragma busy_timeout = ${timeout}`).execute(db);
    }
  }

  override async releaseMigrationLock(db: Kysely<any>): Promise<void> {
    if (!this.#locked) return;
    this.#locked = false;
    await sql`commit`.execute(db);
  }
}

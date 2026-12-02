import { retryWhileBusy } from "./sqlite-busy.js";
import { SqliteAdapter, SqliteDialect, sql, type DialectAdapter, type Kysely, type SqliteDatabase, type SqliteDialectConfig } from "kysely";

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
 *
 * The write lock is held for the whole pass, so while one process migrates, other processes' writes
 * wait for it and fail with SQLITE_BUSY after their `busy_timeout` (5s, see `createDatabase`); reads
 * carry on under WAL. Migrations therefore stay short: schema changes and small backfills, not
 * long data rewrites (decisions.md D25).
 */
export class LockingSqliteDialect extends SqliteDialect {
  readonly #database: TransactionAwareDatabase;

  /** Takes the better-sqlite3 handle itself, whose `inTransaction` the lock's release reads. */
  constructor(config: SqliteDialectConfig & { database: TransactionAwareDatabase }) {
    super(config);
    this.#database = config.database;
  }

  override createAdapter(): DialectAdapter {
    const database = this.#database;
    return new LockingSqliteAdapter(() => database.inTransaction);
  }
}

/** A better-sqlite3 `Database`, as far as the lock needs it. */
type TransactionAwareDatabase = SqliteDatabase & { readonly inTransaction: boolean };

class LockingSqliteAdapter extends SqliteAdapter {
  #locked = false;

  constructor(private readonly inTransaction: () => boolean) {
    super();
  }

  /**
   * Polls instead of letting `busy_timeout` wait: better-sqlite3 waits synchronously, which would
   * stall every other connection in the same process, including the one holding the lock.
   */
  override async acquireMigrationLock(db: Kysely<any>): Promise<void> {
    const { rows } = await sql<{ timeout: number }>`pragma busy_timeout`.execute(db);
    const timeout = Number(rows[0]?.timeout ?? 0);
    await sql`pragma busy_timeout = 0`.execute(db);
    try {
      await retryWhileBusy(() => sql`begin immediate`.execute(db), LOCK_WAIT_MS, RETRY_MS);
      this.#locked = true;
    } finally {
      await sql.raw(`pragma busy_timeout = ${timeout}`).execute(db);
    }
  }

  /**
   * Commits what the pass ran. SQLite may already have rolled the transaction back itself (after
   * SQLITE_FULL or an I/O error); a `commit` then fails with "no transaction is active", and since
   * Kysely releases the lock in a `finally`, that error would replace the one that caused it. So it
   * commits only while a transaction is open (`autocommit` is off), and otherwise leaves the
   * migration's own error to surface.
   */
  override async releaseMigrationLock(db: Kysely<any>): Promise<void> {
    if (!this.#locked) return;
    this.#locked = false;
    if (this.inTransaction()) await sql`commit`.execute(db);
  }
}


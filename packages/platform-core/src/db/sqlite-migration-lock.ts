import { ScaffoldError } from "../shared/errors.js";
import { retryWhileBusy } from "./sqlite-busy.js";
import {
  SqliteAdapter,
  SqliteDialect,
  SqliteDriver,
  sql,
  type DatabaseConnection,
  type DialectAdapter,
  type Driver,
  type Kysely,
  type SqliteDatabase,
  type SqliteDialectConfig,
} from "kysely";

/** How long a migration waits for another connection's migration to finish (Postgres waits an hour). */
const LOCK_WAIT_MS = 10 * 60 * 1000;
const RETRY_MS = 20;
/**
 * How long releasing the lock retries a `commit` that SQLite answers with SQLITE_BUSY. Kept short:
 * while it retries, the connection holds SQLite's PENDING lock, which in rollback-journal mode keeps
 * other processes from starting new reads. Past it, the pass is rolled back and reported.
 */
const COMMIT_BUSY_WAIT_MS = 5_000;

/**
 * Kysely's SQLite adapter takes no migration lock, since one Kysely instance has one connection.
 * But several processes (the HTTP server, stdio MCP servers, the admin CLI) open the same file, and
 * two of them migrating at once would both run `0001_initial`. This dialect makes the migration lock
 * a `begin immediate` transaction, SQLite's database-wide write lock, held from before the Migrator
 * reads the applied names until its last migration is recorded (decisions.md D25).
 *
 * That transaction is also the pass's transaction, so a pass is atomic as on Postgres (D29): the
 * adapter reports transactional DDL, so Kysely wraps the pass in `db.transaction()`, and while the
 * lock is held the driver makes that transaction's begin and commit no-ops and its rollback roll
 * back the lock's transaction. A failing migration therefore leaves nothing of its pass behind, and
 * releasing the lock commits a pass that succeeded. A migration receives that Kysely transaction, so
 * it can't open one of its own, and `PRAGMA foreign_keys = OFF` has no effect inside it (D29).
 *
 * The write lock is held for the whole pass, so while one process migrates, other processes' writes
 * wait for it and fail with SQLITE_BUSY after their `busy_timeout` (5s, see `createDatabase`); reads
 * carry on under WAL. Migrations therefore stay short: schema changes and small backfills, not
 * long data rewrites (decisions.md D25).
 */
export class LockingSqliteDialect extends SqliteDialect {
  readonly #config: SqliteDialectConfig;
  readonly #database: TransactionAwareDatabase;
  /**
   * Shared by everything that uses the Kysely instance: while it is held, any transaction on the
   * handle joins the migration pass. So nothing else may use the handle during `migrateToLatest`.
   */
  readonly #lock: MigrationLockState = { held: false, failed: false, outcome: undefined };

  /** Takes the better-sqlite3 handle itself, whose `inTransaction` the lock reads. */
  constructor(config: SqliteDialectConfig & { database: TransactionAwareDatabase }) {
    super(config);
    this.#config = config;
    this.#database = config.database;
  }

  override createAdapter(): DialectAdapter {
    const database = this.#database;
    return new LockingSqliteAdapter(this.#lock, () => database.inTransaction);
  }

  override createDriver(): Driver {
    const database = this.#database;
    return new LockingSqliteDriver(this.#config, this.#lock, () => database.inTransaction);
  }
}

/** A better-sqlite3 `Database`, as far as the lock needs it. */
type TransactionAwareDatabase = SqliteDatabase & { readonly inTransaction: boolean };

/** What the adapter and the driver share: whether the connection holds the migration lock. */
interface MigrationLockState {
  held: boolean;
  /** Set when the pass's transaction was rolled back (or tried to be) while the lock was held. */
  failed: boolean;
  /**
   * How the last pass's transaction ended, as far as releasing the lock saw: `committed`,
   * `rolled_back`, or undefined when no pass has released the lock since it was last taken or the
   * handle is still inside the pass's transaction.
   */
  outcome: "committed" | "rolled_back" | undefined;
}

class LockingSqliteAdapter extends SqliteAdapter {
  constructor(
    private readonly lock: MigrationLockState,
    private readonly inTransaction: () => boolean,
  ) {
    super();
  }

  /** Makes Kysely run each pass in a transaction, which the driver maps onto the lock's. */
  override get supportsTransactionalDdl(): boolean {
    return true;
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
      this.lock.held = true;
      this.lock.failed = false;
      this.lock.outcome = undefined;
    } finally {
      await sql.raw(`pragma busy_timeout = ${timeout}`).execute(db);
    }
  }

  /**
   * Commits a pass that succeeded. After a failure the driver has already rolled the transaction
   * back, and SQLite may have rolled it back itself (after SQLITE_FULL or an I/O error); a `commit`
   * then fails with "no transaction is active", and since Kysely releases the lock in a `finally`,
   * that error would replace the one that caused it. So it commits only while a transaction is open.
   *
   * If the driver's rollback of a failed pass failed, the transaction is still open here, holding the
   * failed pass; it must not be committed. So after a failure this only rolls back, and keeps quiet if
   * that fails too: the migration's error is the one Kysely is reporting, and `migrateToLatest` sees
   * the handle still inside a transaction (`inOpenSqliteTransaction`) and deals with it.
   *
   * A `commit` that fails with SQLITE_BUSY (a reader in rollback-journal mode holding a shared lock)
   * leaves the transaction open and can be retried, so it is retried for up to `COMMIT_BUSY_WAIT_MS`
   * (seconds, since the retrying connection blocks new readers meanwhile), polling with
   * `busy_timeout` 0 for the reason `acquireMigrationLock` gives; the pass has fully run. Any other
   * failure (a deferred foreign key violation), or BUSY past that wait, also leaves the transaction
   * open, with the pass's migrations recorded but not committed. The connection would then read them
   * as applied, and the next transaction on it would fail. So it rolls back and rethrows.
   *
   * A pass that succeeded but whose transaction is already gone was rolled back by SQLite itself
   * part-way (an I/O error or SQLITE_FULL inside a statement whose error didn't reach the migration),
   * so its recorded migrations were discarded. That throws rather than letting the pass count as
   * applied.
   *
   * Records how the pass ended in `outcome`, which `migrateToLatest` reads when it can't re-read the
   * applied names after a failure (`sqlitePassRolledBack`).
   */
  override async releaseMigrationLock(db: Kysely<any>): Promise<void> {
    if (!this.lock.held) return;
    const failed = this.lock.failed;
    this.lock.held = false;
    this.lock.failed = false;
    if (!this.inTransaction()) {
      this.lock.outcome = "rolled_back";
      if (failed) return;
      throw new ScaffoldError(
        "CONFLICT",
        "The migration pass ran, but SQLite had already ended its transaction when it was to be committed, so nothing of the pass was kept.",
        "SQLite rolls a transaction back itself after an I/O error or a full disk (SQLITE_FULL). Check the disk and the database file, then start again.",
      );
    }
    if (failed) {
      try {
        await sql`rollback`.execute(db);
      } catch {
        // the migration's error is the one to report; `migrateToLatest` rolls back once more if still open
      }
      this.recordRollback();
      return;
    }
    try {
      await this.commit(db);
      this.lock.outcome = "committed";
    } catch (err) {
      if (this.inTransaction()) {
        try {
          await sql`rollback`.execute(db);
        } catch {
          // the commit's error is the one to report; `migrateToLatest` rolls back once more if still open
        }
      }
      this.recordRollback();
      throw err;
    }
  }

  /** After a rollback attempt: rolled back if the handle is outside a transaction, else still open. */
  private recordRollback(): void {
    this.lock.outcome = this.inTransaction() ? undefined : "rolled_back";
  }

  /**
   * `commit`, retried for a short while when SQLite answers SQLITE_BUSY, without blocking the event
   * loop. Failing to restore `busy_timeout` afterwards never fails it: after a successful commit the
   * pass is committed and must not be reported as failed, and after a failed one the commit's error is
   * the one to report. The restore is tried twice; if both fail, the handle keeps `busy_timeout` 0
   * (its writes then fail at once on contention instead of waiting), so a process warning says so.
   */
  private async commit(db: Kysely<any>): Promise<void> {
    const { rows } = await sql<{ timeout: number }>`pragma busy_timeout`.execute(db);
    const timeout = Number(rows[0]?.timeout ?? 0);
    await sql`pragma busy_timeout = 0`.execute(db);
    try {
      await retryWhileBusy(() => sql`commit`.execute(db), COMMIT_BUSY_WAIT_MS, RETRY_MS);
    } finally {
      await restoreBusyTimeout(db, timeout);
    }
  }

  /** Whether the better-sqlite3 handle is inside a transaction. */
  isInTransaction(): boolean {
    return this.inTransaction();
  }

  /** Whether the last pass's transaction is known to have been rolled back. */
  lastPassRolledBack(): boolean {
    return this.lock.outcome === "rolled_back";
  }
}

/**
 * Sets `busy_timeout` back to `timeout` after the commit's polling, trying twice. Never throws (see
 * `commit`); if both tries fail, emits a process warning (`SCAFFOLD_SQLITE_BUSY_TIMEOUT`) naming the
 * value the handle was left with, so it isn't silently 0.
 */
async function restoreBusyTimeout(db: Kysely<any>, timeout: number): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await sql.raw(`pragma busy_timeout = ${timeout}`).execute(db);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  process.emitWarning(
    `Could not restore SQLite's busy_timeout to ${timeout} ms after the migration commit (${reason}); this connection keeps busy_timeout 0, so its writes fail at once while another connection writes. Restart the process to reset it.`,
    { code: "SCAFFOLD_SQLITE_BUSY_TIMEOUT" },
  );
}

/**
 * Whether `db` is a `LockingSqliteDialect` handle that is still inside a transaction, as after a
 * failed pass or a failed `commit` whose rollbacks failed too. What it reads would include uncommitted rows, so
 * `migrateToLatest` doesn't decide on a retry from it. Always false on other dialects.
 */
export function inOpenSqliteTransaction(db: Kysely<any>): boolean {
  const adapter = db.getExecutor().adapter;
  return adapter instanceof LockingSqliteAdapter && adapter.isInTransaction();
}

/**
 * Whether `db` is a `LockingSqliteDialect` handle whose last migration pass is known to have been
 * rolled back when the lock was released. Always false on other dialects.
 */
export function sqlitePassRolledBack(db: Kysely<any>): boolean {
  const adapter = db.getExecutor().adapter;
  return adapter instanceof LockingSqliteAdapter && adapter.lastPassRolledBack();
}

/**
 * Kysely's SQLite driver, except that while the migration lock is held, a transaction is the
 * lock's: begin and commit do nothing (the lock's release commits). Rollback, with or without the
 * lock, rolls back only if SQLite hasn't already: after SQLITE_FULL or an I/O error SQLite ends the
 * transaction itself, and a `rollback` would then fail with "no transaction is active" and replace
 * the error that caused it. While the lock is held, it marks the pass failed, so the release rolls
 * back rather than commits.
 */
class LockingSqliteDriver extends SqliteDriver {
  constructor(
    config: SqliteDialectConfig,
    private readonly lock: MigrationLockState,
    private readonly inTransaction: () => boolean,
  ) {
    super(config);
  }

  override async beginTransaction(connection: DatabaseConnection): Promise<void> {
    if (!this.lock.held) await super.beginTransaction(connection);
  }

  override async commitTransaction(connection: DatabaseConnection): Promise<void> {
    if (!this.lock.held) await super.commitTransaction(connection);
  }

  /**
   * While the lock is held, a rollback marks the pass failed first, even when SQLite has already
   * ended the transaction itself (a migration failing with SQLITE_FULL or an I/O error): otherwise
   * the release would take the pass for one that succeeded, and its "already ended its transaction"
   * error would replace the migration's. A rollback that fails is swallowed: Kysely would otherwise
   * throw the rollback's error in place of the failed migration's. `releaseMigrationLock` then sees
   * the pass marked failed and the transaction still open, and rolls back again instead of committing.
   */
  override async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    if (this.lock.held) this.lock.failed = true;
    if (!this.inTransaction()) return;
    if (!this.lock.held) return super.rollbackTransaction(connection);
    try {
      await super.rollbackTransaction(connection);
    } catch {
      // left to releaseMigrationLock, so the migration's error is the one reported
    }
  }
}

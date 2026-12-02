import { sql, type Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider, type MigrationResultSet } from "kysely/migration";
import { ScaffoldError } from "../shared/errors.js";
import { inOpenSqliteTransaction, sqlitePassRolledBack } from "./sqlite-migration-lock.js";
import { tableExists } from "./table-exists.js";

/** A named set of migrations: the platform's own, or one module's. */
export interface MigrationSource {
  name: string;
  migrations: Record<string, Migration>;
}

/** The bookkeeping table keeps its historical name so existing databases carry on. */
const MIGRATION_TABLE = "tasker_migrations";
const noop: Migration = { up: async () => {} };

/**
 * Tasker's migrations from before the suite, which keep their unprefixed names because the
 * database records them (decisions.md D7). They are the only unprefixed names allowed.
 */
const HISTORICAL_SOURCE = "tasker";
const HISTORICAL_NAMES: ReadonlySet<string> = new Set([
  "0001_initial",
  "0002_agent_identities",
  "0003_api_tokens",
  "0004_playbooks",
  "0005_status_descriptions",
  "0006_saved_views",
  "0007_checklists",
  "0008_custom_fields",
]);

/**
 * The union of every source's migrations, keyed by the name the database records. Every name is
 * prefixed by its source (`tasker/0009_...`, `docs/0001_...`, `platform/0001_...`), except Tasker's
 * historical `0001_initial` to `0008_custom_fields` (docs/suite/platform.md §4, decisions.md D7).
 * A wrong prefix, or an unprefixed name from anywhere else, would silently land in the wrong pass,
 * so it throws. Key order is not run order; see `migrateToLatest`.
 */
export function composeMigrations(sources: readonly MigrationSource[]): Record<string, Migration> {
  const all: Record<string, Migration> = {};
  const owner = new Map<string, string>();
  for (const source of sources) {
    for (const [name, migration] of Object.entries(source.migrations)) {
      checkName(source.name, name);
      const taken = owner.get(name);
      if (taken !== undefined) {
        throw new ScaffoldError(
          "CONFLICT",
          `Migration "${name}" is defined by both ${taken} and ${source.name}.`,
          "Each source must have a distinct name; its migrations are prefixed with it.",
        );
      }
      owner.set(name, source.name);
      all[name] = migration;
    }
  }
  return all;
}

function checkName(source: string, name: string): void {
  const slash = name.indexOf("/");
  if (slash === -1) {
    if (source === HISTORICAL_SOURCE && HISTORICAL_NAMES.has(name)) return;
    throw new ScaffoldError(
      "VALIDATION",
      `Migration "${name}" of ${source} has no "${source}/" prefix.`,
      `Name it "${source}/${name}". Only Tasker's historical 0001_initial to 0008_custom_fields are unprefixed.`,
    );
  }
  const prefix = name.slice(0, slash);
  if (prefix !== source) {
    throw new ScaffoldError(
      "VALIDATION",
      `Migration "${name}" of ${source} has the prefix "${prefix}/", which belongs to another source.`,
      `Prefix it with its own module's name: "${source}/${name.slice(slash + 1)}".`,
    );
  }
}

/**
 * The passes `migrateToLatest` runs, in order (decisions.md D25): first Tasker's historical
 * (unprefixed) migrations, which create the platform's tables (D23); then each source's prefixed
 * migrations in the order given, which is the platform's and then every module's in load order.
 * Within a pass Kysely runs names alphabetically. Throws on a misnamed or repeated migration.
 */
export function migrationPasses(sources: readonly MigrationSource[]): MigrationSource[] {
  composeMigrations(sources);
  const historical: Record<string, Migration> = {};
  const passes: MigrationSource[] = [{ name: "historical", migrations: historical }];
  for (const source of sources) {
    const prefixed: Record<string, Migration> = {};
    for (const [name, migration] of Object.entries(source.migrations)) {
      if (name.includes("/")) prefixed[name] = migration;
      else historical[name] = migration;
    }
    passes.push({ name: source.name, migrations: prefixed });
  }
  return passes;
}

/**
 * Brings the database up to date with `sources`: the platform's migrations first, then each
 * module's (`[{ name: "platform", ... }, ...modules]`). Kysely's Migrator sorts the names it is
 * given alphabetically, so a single run would put `diagram/...` and `docs/...` before
 * `platform/...`; instead each pass from `migrationPasses` gets a Migrator of its own.
 *
 * Kysely also refuses a run when the table records a migration its provider doesn't list, which is
 * what a process loading fewer modules than the database has seen (the stdio MCP server next to the
 * full HTTP server) would hit. So every pass also lists each already-applied name it doesn't own as
 * a no-op: applied names are never run again, and only the pass's own migrations can be pending.
 * That is only for names this build knows (another pass's) or names of a source that isn't loaded
 * here. An applied name with a loaded source's prefix that this build doesn't define (or an
 * unprefixed name outside Tasker's historical set) means a newer build of that module has migrated
 * the database, so `checkApplied` throws instead of running an old build on a schema it doesn't know.
 *
 * Several processes may migrate one database at once (D25). Each pass runs under the Migrator's
 * lock (Postgres: an advisory lock; SQLite: `LockingSqliteDialect`), in one transaction that a
 * failing migration rolls back (D29). The applied names are read just before it, outside the lock,
 * so another process can record more names in between (later passes of the same modules, or
 * another module set's), and Kysely then refuses the pass because the table records a name the
 * pass didn't list. So when a pass fails without a failed migration, it reads the names again and
 * retries, as long as the new read finds names it didn't have; the set only grows, so this ends.
 * That decision rests on the fresh read, not on Kysely's error text. If that read fails too, the
 * pass's own error is reported, not the read's. Its hint says the outcome is unknown only when it
 * is: some migration of the pass ran to completion, and the pass wasn't seen to be rolled back (on
 * SQLite the lock's release records that), so it may have been committed before the error, as when
 * a connection drops around the commit; the next start reads what was applied and runs only what is
 * pending. A pass none of whose migrations finished had nothing to commit. It never retries while the SQLite handle is still inside a transaction (a failed
 * pass or commit whose rollbacks failed too), since the read would then count
 * the pass's own uncommitted names: it rolls back once more first, and if that fails as well, the
 * error says the handle must be closed.
 *
 * A pass whose migrations are all applied is skipped without a Migrator, so a start with nothing
 * to do takes no lock (on SQLite the lock is the database's write lock). The read that decides
 * this can only be stale towards fewer names, so a pass skipped on it really has nothing pending.
 *
 * Nothing else may use `db` while this runs. On SQLite the migration lock is the connection's own
 * transaction, and while it is held every transaction on the handle is mapped onto it, so another
 * caller's work would join the pass (and its rollback). `Scaffold.open` migrates before it hands the
 * handle to anything else.
 */
export async function migrateToLatest(db: Kysely<any>, sources: readonly MigrationSource[]): Promise<void> {
  const passes = migrationPasses(sources);
  const known = new Set(passes.flatMap((p) => Object.keys(p.migrations)));
  const loaded = new Set(sources.map((s) => s.name));
  for (const pass of passes) {
    let applied = new Set(await appliedMigrationNames(db));
    checkApplied(applied, known, loaded);
    for (;;) {
      if (Object.keys(pass.migrations).every((name) => applied.has(name))) break;
      const { error, results, migrationsRun } = await runPass(db, pass, applied);
      const failed = results?.find((r) => r.status === "Error");
      if (!error && !failed) break;
      if (!(await closeOpenSqliteTransaction(db))) throw migrationFailed(pass.name, failed?.migrationName, error, "handle_open");
      if (!failed) {
        const again = await reread(db);
        if (again === undefined) {
          const rolledBack = migrationsRun === 0 || sqlitePassRolledBack(db);
          throw migrationFailed(pass.name, undefined, error, rolledBack ? "rolled_back" : "unknown");
        }
        if ([...again].some((name) => !applied.has(name))) {
          checkApplied(again, known, loaded);
          applied = again;
          continue;
        }
      }
      if (pass.name === PLATFORM_SOURCE) await checkPlatformTables(db);
      throw migrationFailed(pass.name, failed?.migrationName, error);
    }
  }
}

/** The tables the platform's migrations alter, which Tasker's historical migrations create (decisions.md D23). */
const PLATFORM_SOURCE = "platform";
const PLATFORM_TABLES = ["actors", "api_tokens", "activity"] as const;

/**
 * Called when a platform migration failed: if the platform's tables are missing after the historical
 * pass, no loaded module creates them (Tasker isn't loaded and has never migrated this database), so
 * this throws a `VALIDATION` error saying so instead of the migration's raw error. Based on the
 * database's state, so a module subset opening a database Tasker has already migrated is fine, and
 * `Scaffold.open` and a direct `migrateToLatest` behave the same (decisions.md D28).
 */
async function checkPlatformTables(db: Kysely<any>): Promise<void> {
  const missing = [];
  for (const table of PLATFORM_TABLES) if (!(await tableExists(db, table))) missing.push(table);
  if (missing.length === 0) return;
  throw new ScaffoldError(
    "VALIDATION",
    `The platform's migrations alter tables this database doesn't have (${missing.join(", ")}), and no loaded module creates them.`,
    "Load taskerModule, whose historical migrations create the platform's tables (decisions.md D23), or open a database Tasker has already migrated.",
    { missing },
  );
}

/** The source a recorded name belongs to: its prefix, or Tasker for the historical unprefixed names. */
function ownerOf(name: string): string | undefined {
  const slash = name.indexOf("/");
  if (slash !== -1) return name.slice(0, slash);
  return HISTORICAL_NAMES.has(name) ? HISTORICAL_SOURCE : undefined;
}

/**
 * Throws when the database records a migration that belongs to a source loaded here but that this
 * build doesn't define: a newer build of that module (or of the platform) has migrated the database.
 * Names of sources that aren't loaded are fine; their passes are skipped (decisions.md D25).
 */
function checkApplied(applied: ReadonlySet<string>, known: ReadonlySet<string>, loaded: ReadonlySet<string>): void {
  const unknown = [...applied].filter((name) => {
    if (known.has(name)) return false;
    const owner = ownerOf(name);
    return owner === undefined || loaded.has(owner);
  });
  if (unknown.length === 0) return;
  const shown = unknown.sort().map((n) => `"${n}"`).join(", ");
  throw new ScaffoldError(
    "CONFLICT",
    `This build is older than the database: it records migration${unknown.length > 1 ? "s" : ""} ${shown}, which this build doesn't define.`,
    "A newer build of a loaded module has migrated this database. Update this checkout or install (git pull / npm ci), rebuild (npm run build) and start again; don't point an older build at a newer database.",
    { unknown },
  );
}

/**
 * Runs one pass. `migrationsRun` counts the pass's own migrations whose `up` finished: while it is 0,
 * the pass's transaction holds nothing of the pass, so a failure can't have committed any of it.
 */
async function runPass(
  db: Kysely<any>,
  pass: MigrationSource,
  applied: ReadonlySet<string>,
): Promise<MigrationResultSet & { migrationsRun: number }> {
  const known: Record<string, Migration> = {};
  for (const name of applied) if (!(name in pass.migrations)) known[name] = noop;
  let migrationsRun = 0;
  const counted: Record<string, Migration> = {};
  for (const [name, migration] of Object.entries(pass.migrations)) {
    counted[name] = {
      ...migration,
      async up(trx) {
        await migration.up(trx);
        migrationsRun++;
      },
    };
  }
  const all = { ...known, ...counted };
  const provider: MigrationProvider = {
    async getMigrations() {
      return all;
    },
  };
  const migrator = new Migrator({
    db,
    provider,
    migrationTableName: MIGRATION_TABLE,
    migrationLockTableName: "tasker_migrations_lock",
    allowUnorderedMigrations: true,
  });
  const result = await migrator.migrateToLatest();
  return { ...result, migrationsRun };
}

/**
 * What is known about a failed pass: `rolled_back` (nothing of it was kept), `handle_open` (the
 * SQLite handle couldn't roll it back and is still inside its transaction), or `unknown` (it failed
 * without a failed migration after some of its migrations had run, wasn't seen to be rolled back,
 * and the applied names couldn't be read back, so it may have been committed before the error, as
 * when a connection drops around the commit).
 */
type PassOutcome = "rolled_back" | "handle_open" | "unknown";

function migrationFailed(pass: string, migration: string | undefined, error: unknown, outcome: PassOutcome = "rolled_back"): ScaffoldError {
  const cause = error instanceof Error ? error.message : String(error);
  if (outcome === "unknown") {
    return new ScaffoldError(
      "CONFLICT",
      `Database migration failed (${pass} migrations), and the applied migrations could not be read back afterwards: ${cause}`,
      "Whether the pass was kept is unknown: it may have been committed before the error. Migrations recorded before it stay applied. Start again once the database is reachable; the next start reads which migrations were applied and runs only those still pending.",
      { pass, cause, outcome_unknown: true },
    );
  }
  if (outcome === "handle_open") {
    return new ScaffoldError(
      "CONFLICT",
      `Database migration failed${migration ? ` at ${migration}` : ""} (${pass} migrations), and the SQLite handle could not roll the pass back: ${cause}`,
      "The handle is still inside the pass's transaction; close it (db.destroy()) without using it, which discards the pass. Migrations recorded before the pass stay applied. Fix the cause and start again with a new handle.",
      { pass, migration, cause, handle_open: true },
    );
  }
  return new ScaffoldError(
    "CONFLICT",
    `Database migration failed${migration ? ` at ${migration}` : ""} (${pass} migrations): ${cause}`,
    "Nothing of the failing pass was kept; migrations recorded before it stay applied and are not run again. Fix the cause and start again; if another process was migrating the same database, starting again is enough. If the error names a missing table or column, check that every module that has migrated this database is loaded and up to date.",
    { pass, migration, cause },
  );
}

/**
 * After a failed pass: if the SQLite handle is still inside a transaction (a failed pass or commit
 * whose rollbacks failed too), rolls back once more. Returns whether the handle is now outside one; always
 * true on other dialects.
 */
async function closeOpenSqliteTransaction(db: Kysely<any>): Promise<boolean> {
  if (!inOpenSqliteTransaction(db)) return true;
  try {
    await sql`rollback`.execute(db);
  } catch {
    // reported by the caller as a handle that must be closed
  }
  return !inOpenSqliteTransaction(db);
}

/** The applied names read again after a failed pass, or undefined if that read fails too. */
async function reread(db: Kysely<any>): Promise<Set<string> | undefined> {
  try {
    return new Set(await appliedMigrationNames(db));
  } catch {
    return undefined;
  }
}

async function appliedMigrationNames(db: Kysely<any>): Promise<string[]> {
  if (!(await tableExists(db, MIGRATION_TABLE))) return [];
  const rows = await db.selectFrom(MIGRATION_TABLE).select("name").execute();
  return rows.map((r) => r.name as string);
}

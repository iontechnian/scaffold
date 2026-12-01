import type { Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";
import { ScaffoldError } from "../shared/errors.js";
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
 * The union of every source's migrations, keyed by the name the database records. Names must be
 * unique across sources: new ones are prefixed by their module (`tasker/0009_...`, `docs/0001_...`),
 * and Tasker's historical `0001_initial` to `0008_custom_fields` keep their unprefixed names
 * (docs/suite/platform.md §4, decisions.md D7). Key order is not run order; see `migrateToLatest`.
 */
export function composeMigrations(sources: readonly MigrationSource[]): Record<string, Migration> {
  const all: Record<string, Migration> = {};
  const owner = new Map<string, string>();
  for (const source of sources) {
    for (const [name, migration] of Object.entries(source.migrations)) {
      const taken = owner.get(name);
      if (taken !== undefined) {
        throw new ScaffoldError(
          "CONFLICT",
          `Migration "${name}" is defined by both ${taken} and ${source.name}.`,
          `Prefix new migrations with their module's name, e.g. "${source.name}/${name.replace(/^[^/]*\//, "")}".`,
        );
      }
      owner.set(name, source.name);
      all[name] = migration;
    }
  }
  return all;
}

/**
 * The passes `migrateToLatest` runs, in order (decisions.md D25): first every unprefixed
 * (historical) name, which is Tasker's `0001_initial` to `0008_custom_fields` and creates the
 * platform's tables (D23); then each source's prefixed migrations in the order given, which is the
 * platform's and then every module's in load order. Within a pass Kysely runs names alphabetically.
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
 * The applied names are read once before the first pass, outside Kysely's lock; two processes with
 * different module sets migrating the same database at the same instant can still trip the check,
 * and the second one then succeeds on its next start (D25).
 */
export async function migrateToLatest(db: Kysely<any>, sources: readonly MigrationSource[]): Promise<void> {
  const applied = new Set(await appliedMigrationNames(db));
  for (const pass of migrationPasses(sources)) {
    const known: Record<string, Migration> = {};
    for (const name of applied) if (!(name in pass.migrations)) known[name] = noop;
    const all = { ...known, ...pass.migrations };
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
    const { error, results } = await migrator.migrateToLatest();
    const failed = results?.find((r) => r.status === "Error");
    if (error || failed) {
      throw new Error(`Database migration failed${failed ? ` at ${failed.migrationName}` : ""}: ${String(error)}`);
    }
    for (const r of results ?? []) applied.add(r.migrationName);
  }
}

async function appliedMigrationNames(db: Kysely<any>): Promise<string[]> {
  if (!(await tableExists(db, MIGRATION_TABLE))) return [];
  const rows = await db.selectFrom(MIGRATION_TABLE).select("name").execute();
  return rows.map((r) => r.name as string);
}

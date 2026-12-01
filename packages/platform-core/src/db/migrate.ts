import type { Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";
import { ScaffoldError } from "../shared/errors.js";

/** A named set of migrations: the platform's own, or one module's. */
export interface MigrationSource {
  name: string;
  migrations: Record<string, Migration>;
}

/**
 * The union of every source's migrations, keyed by the name the database records. Names must be
 * unique across sources: new ones are prefixed by their module (`tasker/0009_...`, `docs/0001_...`),
 * and Tasker's historical `0001_initial` to `0008_custom_fields` keep their unprefixed names
 * (docs/suite/platform.md §4, decisions.md D7).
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
          `Prefix new migrations with their module's name, e.g. "${source.name}/${name}".`,
        );
      }
      owner.set(name, source.name);
      all[name] = migration;
    }
  }
  return all;
}

/**
 * Brings the database up to date with `migrations` (usually `composeMigrations(...)`). The
 * bookkeeping table keeps its historical name, `tasker_migrations`, so existing databases carry on;
 * unordered migrations are allowed so modules add theirs independently.
 */
export async function migrateToLatest(db: Kysely<any>, migrations: Record<string, Migration>): Promise<void> {
  const provider: MigrationProvider = {
    async getMigrations() {
      return migrations;
    },
  };
  const migrator = new Migrator({
    db,
    provider,
    migrationTableName: "tasker_migrations",
    migrationLockTableName: "tasker_migrations_lock",
    allowUnorderedMigrations: true,
  });
  const { error, results } = await migrator.migrateToLatest();
  const failed = results?.find((r) => r.status === "Error");
  if (error || failed) {
    throw new Error(`Database migration failed${failed ? ` at ${failed.migrationName}` : ""}: ${String(error)}`);
  }
}

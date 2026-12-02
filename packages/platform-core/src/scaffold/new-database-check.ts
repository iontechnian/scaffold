import { statSync } from "node:fs";
import type { DatabaseConfig } from "../db/connection.js";
import type { MigrationSource } from "../db/migrate.js";
import { ScaffoldError } from "../shared/errors.js";

/**
 * Refuses, before anything is opened, a new SQLite file that the module set couldn't migrate: the
 * platform's migrations alter tables that only Tasker's historical migrations create (decisions.md
 * D23), so with none of those loaded the migrator would fail on the new file and leave it behind
 * (D28). `passes` are `migrationPasses(sources)`, whose first pass holds the historical migrations.
 * An existing non-empty file (Tasker may have migrated it), `:memory:` and Postgres are left to the
 * migrator, which refuses the same case with the same error from the database's state.
 */
export function refuseNewDatabaseWithoutPlatformTables(config: DatabaseConfig, passes: readonly MigrationSource[]): void {
  if (config.driver !== "sqlite" || config.path === ":memory:") return;
  if (Object.keys(passes[0]?.migrations ?? {}).length > 0) return;
  // An empty file (0 bytes, e.g. left by a failed open or `touch`) holds nothing Tasker migrated: new too.
  if ((statSync(config.path, { throwIfNoEntry: false })?.size ?? 0) > 0) return;
  throw new ScaffoldError(
    "VALIDATION",
    `Cannot create the new database "${config.path}": the platform's migrations alter its tables (actors, api_tokens, activity), and no loaded module creates them.`,
    "Load taskerModule, whose historical migrations create the platform's tables (decisions.md D23), or open a database Tasker has already migrated.",
  );
}

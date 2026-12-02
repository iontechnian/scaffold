import { resolveDataDir } from "@scaffold/docs-core";
import { ScaffoldError, resolveDatabaseUrl } from "@scaffold/platform-core";

/**
 * The directory Docs keeps its files in, checked at startup before the database is opened, so a
 * Postgres deployment without `SCAFFOLD_DATA_DIR` stops here with a message naming the variable
 * instead of failing on its first upload (docs/suite/docs.md §3). Resolved from the same database
 * URL and variables as the docs module's own store (`docsRoot`), so the two agree. Null for an
 * in-memory database, whose files are kept in memory.
 */
export function startupDataDir(): string | null {
  try {
    return resolveDataDir(resolveDatabaseUrl());
  } catch (err) {
    if (!(err instanceof ScaffoldError)) throw err;
    console.error(`${err.message}\n  ${err.hint}`);
    process.exit(1);
  }
}

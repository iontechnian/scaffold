import { resolveDataDir } from "@scaffold/docs-core";
import { ScaffoldError } from "@scaffold/platform-core";

/**
 * The directory Docs keeps its files in (`SCAFFOLD_DATA_DIR`, else `~/.scaffold/data`; `/data` in
 * Docker), checked at startup before the database is opened, so a refused value stops here with a
 * message naming the variable instead of failing on the first upload (docs/suite/docs.md §3). The
 * same rule as the docs module's own store (`docsRoot`), so the two agree.
 */
export function startupDataDir(): string {
  try {
    return resolveDataDir();
  } catch (err) {
    if (!(err instanceof ScaffoldError)) throw err;
    console.error(`${err.message}\n  ${err.hint}`);
    process.exit(1);
  }
}

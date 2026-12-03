import { resolveDataDir } from "@scaffold/docs-core";
import { readEnv, resolveDatabaseUrl } from "@scaffold/platform-core";
import { servedMcpModules } from "./modules.js";

/**
 * What the stdio entry point checks before opening the database: the MCP modules it serves
 * (`SCAFFOLD_MCP_MODULES`), and Docs' data directory, but only when Docs' tools are served. The
 * docs module opens without one (decisions.md D34; only its file operations would fail), so a
 * Tasker-only stdio server on Postgres starts without `SCAFFOLD_DATA_DIR`, as before DOCS-11.
 * `dataDir` is null when Docs isn't served or the database is in memory. Throws a `ScaffoldError`
 * for a bad filter, or for Docs on Postgres without `SCAFFOLD_DATA_DIR` (D40).
 */
export function stdioStartup(env: NodeJS.ProcessEnv = process.env) {
  const modules = servedMcpModules("stdio", env);
  const servesDocs = modules.some((m) => m.name === "docs");
  const dataDir = servesDocs ? resolveDataDir(resolveDatabaseUrl(readEnv("DATABASE_URL", env) ?? ""), env) : null;
  return { modules, dataDir };
}

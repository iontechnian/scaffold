import { resolveDataDir } from "@scaffold/docs-core";
import { servedMcpModules } from "./modules.js";

/**
 * What the stdio entry point checks before opening the database: the MCP modules it serves
 * (`SCAFFOLD_MCP_MODULES`), and Docs' data directory, but only when Docs' tools are served
 * (decisions.md D34, D40). `dataDir` is null when Docs isn't served. Throws a `ScaffoldError` for a
 * bad filter or a refused `SCAFFOLD_DATA_DIR`.
 */
export function stdioStartup(env: NodeJS.ProcessEnv = process.env) {
  const modules = servedMcpModules("stdio", env);
  const servesDocs = modules.some((m) => m.name === "docs");
  const dataDir = servesDocs ? resolveDataDir(env) : null;
  return { modules, dataDir };
}

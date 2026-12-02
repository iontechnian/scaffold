import { ScaffoldError } from "@scaffold/platform-core";
import type { McpModule } from "./mcp-module.js";

/**
 * The module every server must load: the preamble names its tools (register_agent, get_overview,
 * get_activity), and every deployment loads Tasker (decisions.md D23).
 */
export const REQUIRED_MCP_MODULE = "tasker";

/** Refuses a module list `createMcpServer` can't serve: a name given twice, or no Tasker module. */
export function checkModules(modules: readonly Pick<McpModule<object>, "name">[]): void {
  const seen = new Set<string>();
  for (const { name } of modules) {
    if (seen.has(name)) throw new ScaffoldError("CONFLICT", `MCP module "${name}" is given twice.`, "Pass each McpModule once to createMcpServer, and give every module its own name.");
    seen.add(name);
  }
  if (!seen.has(REQUIRED_MCP_MODULE)) {
    throw new ScaffoldError(
      "VALIDATION",
      `No "${REQUIRED_MCP_MODULE}" MCP module was given.`,
      "Include tasker-mcp's taskerMcp in createMcpServer's modules: the instructions preamble names its tools and every deployment loads Tasker (decisions.md D23).",
    );
  }
}

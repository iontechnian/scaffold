import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { checkModules } from "./check-modules.js";
import { composeInstructions } from "./instructions.js";
import type { McpContext } from "./mcp-context.js";
import type { McpHandle } from "./mcp-handle.js";
import type { McpModule } from "./mcp-module.js";
import { createRun } from "./run.js";

/** What clients see as the server's name and version. */
export interface McpServerInfo {
  name: string;
  version: string;
}

/**
 * Builds one MCP server from every module, bound to one connection identity (`scaffold`).
 * Transport-agnostic: stdio entry points and the HTTP server's /mcp (one server per request) both
 * use it. Tools come first (each module's in its own order, modules in the order given), then
 * resources, then prompts; the instructions are the platform preamble followed by each module's
 * section. Throws a `ScaffoldError` when a module name is given twice or no `tasker` module is given
 * (the preamble names its tools, D23); a tool name used by two modules makes the MCP SDK throw here.
 */
export function createMcpServer<S extends object>(
  scaffold: McpHandle<S>,
  modules: readonly McpModule<NoInfer<S>>[],
  info: McpServerInfo = { name: "scaffold", version: "0.1.0" },
): McpServer {
  checkModules(modules);
  const server = new McpServer(info, { instructions: composeInstructions(modules) });
  const ctx: McpContext<S> = { server, svc: scaffold, run: createRun(scaffold) };
  for (const m of modules) for (const register of m.tools) register(ctx);
  for (const m of modules) for (const register of m.resources ?? []) register(ctx);
  for (const m of modules) for (const register of m.prompts ?? []) register(ctx);
  return server;
}

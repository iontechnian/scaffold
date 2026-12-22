import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { checkModules } from "./check-modules.js";
import { composeInstructions } from "./instructions.js";
import type { McpContext } from "./mcp-context.js";
import type { McpHandle } from "./mcp-handle.js";
import type { McpModule } from "./mcp-module.js";
import { createRun } from "./run.js";
import { SCAFFOLD_SERVER_INFO, type McpServerInfo } from "./server-info.js";

/**
 * Builds one MCP server from every module, bound to one connection identity (`scaffold`).
 * Transport-agnostic: the HTTP server's /mcp (one server per request) and tests' in-memory
 * transports use it. Tools come first (each module's in its own order, modules in the order given), then
 * resources, then prompts, then every module's `latePrompts` (prompts named by data, which yield to
 * any name already taken); the instructions are the platform preamble followed by each module's
 * section. Throws a `ScaffoldError` when a module name is given twice or no `tasker` module is given
 * (the preamble names its tools, D23); a tool name used by two modules makes the MCP SDK throw here.
 * `info` defaults to `SCAFFOLD_SERVER_INFO`, the one name every entry point serves under (D40).
 * Async because a registration may read the database (D47): each is awaited in order before the
 * server is returned, so it is complete when it connects.
 */
export async function createMcpServer<S extends object>(
  scaffold: McpHandle<S>,
  modules: readonly McpModule<NoInfer<S>>[],
  info: McpServerInfo = SCAFFOLD_SERVER_INFO,
): Promise<McpServer> {
  checkModules(modules);
  const server = new McpServer(info, { instructions: composeInstructions(modules) });
  const ctx: McpContext<S> = { server, svc: scaffold, run: createRun(scaffold) };
  for (const m of modules) for (const register of m.tools) await register(ctx);
  for (const m of modules) for (const register of m.resources ?? []) await register(ctx);
  for (const m of modules) for (const register of m.prompts ?? []) await register(ctx);
  for (const m of modules) for (const register of m.latePrompts ?? []) await register(ctx);
  return server;
}

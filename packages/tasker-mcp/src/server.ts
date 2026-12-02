import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { composeInstructions, createMcpServer as composeMcpServer } from "@scaffold/platform-mcp";
import type { TaskerHandle } from "./context.js";
import { TASKER_INSTRUCTIONS } from "./instructions.js";
import { taskerMcp } from "./module.js";

export { taskerMcp, TASKER_INSTRUCTIONS };
export type { TaskerHandle };

/** The instructions a server with only Tasker loaded sends: platform-mcp's preamble, then Tasker's section. */
export const INSTRUCTIONS = composeInstructions([taskerMcp]);

/**
 * The name and version MCP clients know the server by. The stdio entry point uses it, and the HTTP
 * server's /mcp keeps it although it composes every loaded module, so clients see no change (decisions.md D30).
 */
export const TASKER_SERVER_INFO = { name: "scaffold-tasker", version: "0.2.0" };

/**
 * Builds the scaffold-tasker MCP server bound to one connection identity (`svc`, a `TaskerService`
 * or a `Scaffold` with Tasker loaded): platform-mcp's `createMcpServer` with Tasker as its only
 * module, under `TASKER_SERVER_INFO`. Only the stdio entry point uses it; the HTTP server's /mcp
 * composes every loaded module itself (scaffold-server's `modules.ts`).
 */
export function createMcpServer(svc: TaskerHandle): McpServer {
  return composeMcpServer(svc, [taskerMcp], TASKER_SERVER_INFO);
}

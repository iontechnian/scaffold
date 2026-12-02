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
 * Builds the scaffold-tasker MCP server bound to one connection identity (`svc`, a `TaskerService`
 * or a `Scaffold` with Tasker loaded): platform-mcp's `createMcpServer` with Tasker as its only
 * module, under the name clients know. The stdio entry point and the HTTP server (/mcp) both use it.
 */
export function createMcpServer(svc: TaskerHandle): McpServer {
  return composeMcpServer(svc, [taskerMcp], { name: "scaffold-tasker", version: "0.2.0" });
}

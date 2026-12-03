import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SCAFFOLD_SERVER_INFO, composeInstructions, createMcpServer as composeMcpServer } from "@scaffold/platform-mcp";
import type { TaskerHandle } from "./context.js";
import { TASKER_INSTRUCTIONS } from "./instructions.js";
import { taskerMcp } from "./module.js";

export { taskerMcp, TASKER_INSTRUCTIONS };
export type { TaskerHandle };

/** The instructions a server with only Tasker loaded sends: platform-mcp's preamble, then Tasker's section. */
export const INSTRUCTIONS = composeInstructions([taskerMcp]);

/**
 * An MCP server with Tasker alone, bound to one connection identity (`svc`, a `TaskerService` or a
 * `Scaffold` with Tasker loaded): platform-mcp's `createMcpServer` with `taskerMcp` as its only
 * module, under the one server name (`SCAFFOLD_SERVER_INFO`). Kept for tests and embedding; the
 * stdio entry point and the HTTP server's /mcp both serve every module (scaffold-server's
 * `mcp-stdio.ts` and `modules.ts`, decisions.md D40). Async because the custom prompts are read
 * from the database (D46).
 */
export function createMcpServer(svc: TaskerHandle): Promise<McpServer> {
  return composeMcpServer(svc, [taskerMcp], SCAFFOLD_SERVER_INFO);
}

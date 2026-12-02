import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpHandle } from "./mcp-handle.js";
import type { Run } from "./run.js";

/** What every tool, resource and prompt registration receives. A module binds `S` to the services it uses. */
export interface McpContext<S extends object> {
  server: McpServer;
  /** This connection's identity. Tools go through `run` so personas (`actor`) work. */
  svc: McpHandle<S>;
  run: Run<S>;
}

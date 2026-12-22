/** What clients see as the server's name and version. */
export interface McpServerInfo {
  name: string;
  version: string;
}

/**
 * The one MCP server's name and version, served at the HTTP server's /mcp (decisions.md
 * D40, D88). 0.3.0 follows the 0.2.0 the server had under its old name, before every module was served
 * from one process named `scaffold`.
 */
export const SCAFFOLD_SERVER_INFO: McpServerInfo = { name: "scaffold", version: "0.3.0" };

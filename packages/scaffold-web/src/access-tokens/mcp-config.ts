// What a person pastes into Claude Code to connect it to this server's /mcp with a new agent token
// (TASKER-7, decisions.md D50). Built in the browser from the page's origin; never sent anywhere.

/** The HTTP MCP endpoint of the server the web app was loaded from. */
export const mcpUrl = (origin: string) => `${origin.replace(/\/+$/, "")}/mcp`;

/** A `.mcp.json` with the `scaffold` server over HTTP, authenticated with `token`. */
export function mcpJson(origin: string, token: string): string {
  return JSON.stringify({ mcpServers: { scaffold: { type: "http", url: mcpUrl(origin), headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
}

/** The same, as a `claude mcp add` command. */
export function claudeMcpAdd(origin: string, token: string): string {
  return `claude mcp add --transport http scaffold ${mcpUrl(origin)} --header "Authorization: Bearer ${token}"`;
}

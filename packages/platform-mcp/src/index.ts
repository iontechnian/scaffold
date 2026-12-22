/**
 * @scaffold/platform-mcp: the MCP layer every tool's mcp package builds on (docs/suite/platform.md §7).
 * One export line per unit.
 */
export type { McpHandle } from "./mcp-handle.js";
export { serialize } from "./serialize.js";
export { ToolText } from "./tool-text.js";
export { readJson, one } from "./read-json.js";
export { read, write } from "./annotations.js";
export { createRun, type Run, type RunOptions } from "./run.js";
export { strictInput, refuseUnknownArguments } from "./strict-input.js";
export type { McpContext } from "./mcp-context.js";
export type { McpModule, McpRegistration } from "./mcp-module.js";
export { PREAMBLE, composeInstructions } from "./instructions.js";
export { REQUIRED_MCP_MODULE, checkModules } from "./check-modules.js";
export { SCAFFOLD_SERVER_INFO, type McpServerInfo } from "./server-info.js";
export { selectMcpModules } from "./select-modules.js";
export { createMcpServer } from "./create-mcp-server.js";

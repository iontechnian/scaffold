import type { McpContext } from "./mcp-context.js";

/**
 * Registers one group of tools, one resource or one prompt on the server. It may be async when what
 * it registers comes from the database (Tasker's custom prompts); `createMcpServer` awaits each one
 * in turn, so the client order stays the listed order (decisions.md D46).
 */
export type McpRegistration<S extends object> = (ctx: McpContext<S>) => void | Promise<void>;

/**
 * One tool's MCP contribution (docs/suite/platform.md §7): a plain object, like `ScaffoldModule`.
 * `S` is the services its registrations use (Tasker: the platform's plus its own). Each list is in
 * the order clients should list them; `createMcpServer` registers every module's tools, then every
 * module's resources, then every module's prompts, in module order.
 */
export interface McpModule<S extends object> {
  /** "tasker", "docs", "diagram": the module's name, as in its `ScaffoldModule`. */
  name: string;
  /**
   * The module's section of the server instructions, appended after the platform preamble. One
   * piece of prose agents read top to bottom, so it's edited as a whole.
   */
  instructions: string;
  tools: readonly McpRegistration<S>[];
  resources?: readonly McpRegistration<S>[];
  prompts?: readonly McpRegistration<S>[];
}

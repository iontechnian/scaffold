import type { McpModule } from "./mcp-module.js";

/**
 * The platform's part of the server instructions: what holds for every tool (identity and
 * personas, catching up on activity, errors with hints). Agents read it first, followed by each
 * module's section. Kept as one document and edited as a whole, like each section.
 *
 * It assumes Tasker is loaded (decisions.md D23): register_agent, get_overview and get_activity are
 * tasker-mcp's tools. `createMcpServer` therefore refuses a module list without a `tasker` module.
 */
export const PREAMBLE = `Identity: every tool accepts an optional "actor". If you are a specialised agent (planner, reviewer, ...), pass your persona id on EVERY call so your comments, claims and changes are attributed to you; the human sees your display name. Personas must be registered once with register_agent (get_overview lists known agents, with each one's owner); a persona belongs to the connection that registered it (an agent token created for a human shares that human's personas; get_overview's you.works_for names them), so pick an id specific to you, and act only as your own personas or shared ones (the built-in planner and reviewer). Without "actor" you act as this connection's default identity.

Use get_activity with the returned cursor to catch up on what others changed since you last looked. Errors include a "hint" explaining how to fix the call.`;

/**
 * The server instructions: the preamble, then each module's section, separated by blank lines.
 * Empty or whitespace-only sections are left out, so they leave no stray blank paragraphs.
 */
export function composeInstructions(modules: readonly Pick<McpModule<object>, "instructions">[]): string {
  return [PREAMBLE, ...modules.map((m) => m.instructions)].filter((s) => s.trim() !== "").join("\n\n");
}

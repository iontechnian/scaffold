import type { McpModule } from "./mcp-module.js";

/**
 * The platform's part of the server instructions: what holds for every tool (identity and
 * personas, catching up on activity, errors with hints). Agents read it first, followed by each
 * module's section. Kept as one document and edited as a whole, like each section.
 */
export const PREAMBLE = `Identity: every tool accepts an optional "actor". If you are a specialised agent (planner, reviewer, ...), pass your persona id on EVERY call so your comments, claims and changes are attributed to you; the human sees your display name. Personas must be registered once with register_agent (get_overview lists known agents). Without "actor" you act as this connection's default identity.

Use get_activity with the returned cursor to catch up on what others changed since you last looked. Errors include a "hint" explaining how to fix the call.`;

/** The server instructions: the preamble, then each module's section, separated by blank lines. */
export function composeInstructions(modules: readonly Pick<McpModule<object>, "instructions">[]): string {
  return [PREAMBLE, ...modules.map((m) => m.instructions)].join("\n\n");
}

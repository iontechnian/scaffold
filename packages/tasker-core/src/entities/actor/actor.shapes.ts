import { z } from "zod";

/**
 * Added to every MCP tool. Lets several agent personas (planner, reviewer, ...) share one MCP
 * connection while each action is attributed to the right one.
 */
export const actingAsShape = {
  actor: z
    .string()
    .optional()
    .describe(
      "Act as this registered agent persona (e.g. `reviewer`), so the action is attributed to it. Omit to act as this connection's default identity. Register personas with register_agent.",
    ),
};

export const registerAgentShape = {
  id: z.string().min(1).max(64).describe('Short handle, e.g. "reviewer" or "planner". Lowercase letters, digits, . _ - @.'),
  display_name: z.string().min(1).max(60).describe('Name shown to humans, e.g. "Reviewer".'),
  description: z.string().max(500).optional().describe("What this agent does; shown in get_overview so other agents know who to involve."),
};

export type RegisterAgentInput = z.infer<z.ZodObject<typeof registerAgentShape>>;

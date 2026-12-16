import { z } from "zod";

// Below Postgres' integer limit (2^31 - 1), so a value always fits its column.
export const MAX_USAGE = 2_000_000_000;
const tokens = (what: string) => z.number().int().min(0).max(MAX_USAGE).optional().describe(`${what} (default 0).`);

/**
 * An agent's usage, in the Agent SDK's own names, so the runner passes a result message's `usage`
 * straight through with its `total_cost_usd` added (`{ ...result.usage, total_cost_usd: result.total_cost_usd }`).
 * The SDK's other usage fields (`server_tool_use`, `service_tier`, ...) are ignored.
 */
export const usageShape = z
  .object({
    input_tokens: tokens("Input tokens"),
    output_tokens: tokens("Output tokens"),
    cache_read_input_tokens: tokens("Input tokens read from the prompt cache"),
    cache_creation_input_tokens: tokens("Input tokens written to the prompt cache"),
    total_cost_usd: z.number().min(0).max(MAX_USAGE / 1_000_000).optional().describe("Cost in US dollars, e.g. 0.42 (default 0): the SDK result message's total_cost_usd."),
  })
  .describe(
    "The agent's usage as the Agent SDK's result message reports it for its session: totals, not increments, so each call replaces the stored values (fields left out are 0). " +
      "A session resumed by a later stage (a follow-up resumes the build's) reports the whole session again, so a run's total counts each session once, taking each field's highest value over that session's rows.",
  );
export type UsageInput = z.infer<typeof usageShape>;

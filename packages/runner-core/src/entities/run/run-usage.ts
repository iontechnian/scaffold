import { z } from "zod";

/** Token counts and cost as a stage or a decision stores them: integers, the cost in micro-dollars (dialect-neutral). */
export interface UsageColumns {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_micros: number;
}

/** Token counts and cost as DTOs give them. */
export interface UsageDTO {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number;
}

// Below Postgres' integer limit (2^31 - 1), so a value always fits its column.
const MAX = 2_000_000_000;
const tokens = (what: string) => z.number().int().min(0).max(MAX).optional().describe(`${what} (default 0).`);

/** An agent's usage, as the Agent SDK reports it for one session (totals, not increments). */
export const usageShape = z
  .object({
    input_tokens: tokens("Input tokens"),
    output_tokens: tokens("Output tokens"),
    cache_read_tokens: tokens("Input tokens read from the prompt cache"),
    cache_write_tokens: tokens("Input tokens written to the prompt cache"),
    cost_usd: z.number().min(0).max(MAX / 1_000_000).optional().describe("Cost in US dollars, e.g. 0.42 (default 0)."),
  })
  .describe("The agent's usage so far, as totals: each call replaces the stored values (fields left out are 0).");
export type UsageInput = z.infer<typeof usageShape>;

export const NO_USAGE: UsageColumns = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_micros: 0 };

export function usageColumns(input: UsageInput): UsageColumns {
  return {
    input_tokens: input.input_tokens ?? 0,
    output_tokens: input.output_tokens ?? 0,
    cache_read_tokens: input.cache_read_tokens ?? 0,
    cache_write_tokens: input.cache_write_tokens ?? 0,
    cost_micros: Math.round((input.cost_usd ?? 0) * 1_000_000),
  };
}

export function usageDTO(u: UsageColumns): UsageDTO {
  return { input_tokens: u.input_tokens, output_tokens: u.output_tokens, cache_read_tokens: u.cache_read_tokens, cache_write_tokens: u.cache_write_tokens, cost_usd: u.cost_micros / 1_000_000 };
}

/** The sum of several rows' usage, as a DTO (a run's totals). */
export function sumUsage(rows: readonly UsageColumns[]): UsageDTO {
  const total = { ...NO_USAGE };
  for (const r of rows) for (const k of Object.keys(total) as (keyof UsageColumns)[]) total[k] += r[k];
  return usageDTO(total);
}

/** Whether two rows' usage is the same. */
export const sameUsage = (a: UsageColumns, b: UsageColumns) => (Object.keys(NO_USAGE) as (keyof UsageColumns)[]).every((k) => a[k] === b[k]);

/** A short text for summaries, e.g. "12.3k tokens, $0.42"; empty when nothing was used. */
export function usageText(u: UsageColumns): string {
  const n = u.input_tokens + u.output_tokens + u.cache_read_tokens + u.cache_write_tokens;
  if (!n && !u.cost_micros) return "";
  // The unit is picked after rounding, so 999,999 reads 1.0M, not 1000.0k.
  const count = n >= 999_950 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  return `${count} tokens, $${(u.cost_micros / 1_000_000).toFixed(2)}`;
}

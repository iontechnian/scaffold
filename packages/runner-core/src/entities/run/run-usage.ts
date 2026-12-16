import type { UsageInput } from "./run-usage.shapes.js";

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

export const NO_USAGE: UsageColumns = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_micros: 0 };

export function usageColumns(input: UsageInput): UsageColumns {
  return {
    input_tokens: input.input_tokens ?? 0,
    output_tokens: input.output_tokens ?? 0,
    cache_read_tokens: input.cache_read_input_tokens ?? 0,
    cache_write_tokens: input.cache_creation_input_tokens ?? 0,
    cost_micros: Math.round((input.total_cost_usd ?? 0) * 1_000_000),
  };
}

export function usageDTO(u: UsageColumns): UsageDTO {
  return { input_tokens: u.input_tokens, output_tokens: u.output_tokens, cache_read_tokens: u.cache_read_tokens, cache_write_tokens: u.cache_write_tokens, cost_usd: u.cost_micros / 1_000_000 };
}

/**
 * A run's totals, as a DTO. Each row holds its session's totals so far (the SDK reports a resumed
 * session's whole spend again), so rows of one session count once, from the last of them in `rows`'
 * order (pass them oldest first); rows without a session are each their own.
 */
export function sumUsage(rows: readonly (UsageColumns & { session_id: string | null })[]): UsageDTO {
  const latest = new Map<string, UsageColumns>();
  const own: UsageColumns[] = [];
  for (const r of rows) {
    if (r.session_id === null) own.push(r);
    else latest.set(r.session_id, r);
  }
  const total = { ...NO_USAGE };
  for (const r of [...own, ...latest.values()]) for (const k of Object.keys(total) as (keyof UsageColumns)[]) total[k] += r[k];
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

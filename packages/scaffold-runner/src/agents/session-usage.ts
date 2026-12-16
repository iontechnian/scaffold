import type { UsageDTO, UsageInput } from "@scaffold/runner-core";

/** The token counts of one query, as the SDK's result message gives them. */
export interface QueryUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/**
 * A session's totals after one more query (RUN-4's usage is per session, D78 (4)). The spike on
 * RUN-5 found that a resumed query's result reports `total_cost_usd` for the whole session but
 * `usage` for that query alone, so the token counts are added to what the session had before and the
 * cost is taken as reported (never below what was recorded).
 */
export function sessionTotals(prior: UsageInput | null, query: QueryUsage, totalCostUsd: number | undefined): UsageInput {
  const p = prior ?? {};
  const add = (a: number | undefined, b: number | undefined) => (a ?? 0) + (b ?? 0);
  return {
    input_tokens: add(p.input_tokens, query.input_tokens),
    output_tokens: add(p.output_tokens, query.output_tokens),
    cache_read_input_tokens: add(p.cache_read_input_tokens, query.cache_read_input_tokens),
    cache_creation_input_tokens: add(p.cache_creation_input_tokens, query.cache_creation_input_tokens),
    total_cost_usd: Math.max(p.total_cost_usd ?? 0, totalCostUsd ?? 0),
  };
}

/**
 * What a session had already spent, from the run's recorded stages: each field's highest value over
 * the stages on that session, as RUN-4 totals them. Lets a follow-up after a restart add to the
 * build's tokens rather than start from zero.
 */
export function priorSessionUsage(stages: { session_id: string | null; usage: UsageDTO }[], session: string): UsageInput | null {
  const rows = stages.filter((s) => s.session_id === session);
  if (!rows.length) return null;
  const max = (f: (u: UsageDTO) => number) => Math.max(...rows.map((r) => f(r.usage)));
  return {
    input_tokens: max((u) => u.input_tokens),
    output_tokens: max((u) => u.output_tokens),
    cache_read_input_tokens: max((u) => u.cache_read_tokens),
    cache_creation_input_tokens: max((u) => u.cache_write_tokens),
    total_cost_usd: max((u) => u.cost_usd),
  };
}

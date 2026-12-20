import type { UsageDTO, UsageInput } from "@scaffold/runner-core";
import { estimateCostUsd } from "./token-prices.js";
import type { TallyTotals } from "./usage-tally.js";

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

/**
 * A query's session totals from whatever it reported (RUN-23): the result's usage and cost when it
 * sent one, and the tally of its streamed assistant messages (`UsageTally`) either way. Each token
 * count is the higher of the two (the result's `usage` leaves subagents out; an aborted query sends
 * no result). A new session's reported cost is taken as is; without one, or on a resumed session
 * (whose reported cost carries on from the total its transcript last saved, which leaves out a query
 * cut short before it), the cost is at least what the session had plus the estimate of this query.
 */
export function queryTotals(prior: UsageInput | null, result: { usage: QueryUsage; totalCostUsd: number | undefined } | null, streamed: TallyTotals): UsageInput {
  const r = result?.usage ?? {};
  const s = streamed.tokens;
  const max = (a: number | undefined, b: number | undefined) => Math.max(a ?? 0, b ?? 0);
  const tokens: QueryUsage = {
    input_tokens: max(r.input_tokens, s.input_tokens),
    output_tokens: max(r.output_tokens, s.output_tokens),
    cache_read_input_tokens: max(r.cache_read_input_tokens, s.cache_read_input_tokens),
    cache_creation_input_tokens: max(r.cache_creation_input_tokens, s.cache_creation_input_tokens),
  };
  const reported = result?.totalCostUsd;
  const cost = reported !== undefined && reported > 0 && !prior ? reported : Math.max(reported ?? 0, (prior?.total_cost_usd ?? 0) + streamed.costUsd);
  return sessionTotals(prior, tokens, cost);
}

/**
 * The usage of a stage a restart cut short without recording it (the runner killed: no stop, no
 * result), from the session's transcript read back (RUN-23): the transcript holds the session's
 * whole history, so each token count is the higher of it and what the run had recorded for the
 * session, and the cost is the recorded one plus an estimate of the tokens the transcript adds.
 */
export function interruptedUsage(prior: UsageInput | null, transcript: TallyTotals): UsageInput {
  const p = prior ?? {};
  const t = transcript.tokens;
  const delta = (a: number | undefined, b: number | undefined) => Math.max((a ?? 0) - (b ?? 0), 0);
  const added: QueryUsage = {
    input_tokens: delta(t.input_tokens, p.input_tokens),
    output_tokens: delta(t.output_tokens, p.output_tokens),
    cache_read_input_tokens: delta(t.cache_read_input_tokens, p.cache_read_input_tokens),
    cache_creation_input_tokens: delta(t.cache_creation_input_tokens, p.cache_creation_input_tokens),
  };
  return sessionTotals(prior, added, (p.total_cost_usd ?? 0) + estimateCostUsd(transcript.model, added));
}

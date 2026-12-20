import type { QueryUsage } from "./session-usage.js";

/** USD per million tokens for one model; cache writes are priced from `input` (1.25x for 5 minutes, 2x for an hour). */
export interface TokenPrice {
  input: number;
  output: number;
  cacheRead: number;
}

/**
 * List prices (claude-api skill, cached 2026-11-03), matched against a model id by substring in
 * this order, so `opus-5-5` comes before `opus-5`. Only used to estimate what an agent spent when
 * the SDK sent no `total_cost_usd`: a query cut short (RUN-23). Keep it current when models change;
 * an id that matches none is priced at `UNKNOWN_MODEL`, the dearest row, so a budget errs early.
 */
export const TOKEN_PRICES: readonly [string, TokenPrice][] = [
  ["fable-5-2", { input: 8, output: 40, cacheRead: 0.2 }],
  ["mythos-5-2", { input: 8, output: 40, cacheRead: 0.2 }],
  ["fable-5", { input: 10, output: 50, cacheRead: 1 }],
  ["mythos-5", { input: 10, output: 50, cacheRead: 1 }],
  ["opus-5-5", { input: 4, output: 20, cacheRead: 0.2 }],
  ["opus", { input: 5, output: 25, cacheRead: 0.5 }],
  ["sonnet-5-5", { input: 2, output: 10, cacheRead: 0.1 }],
  ["sonnet-5", { input: 2, output: 10, cacheRead: 0.2 }],
  ["sonnet", { input: 3, output: 15, cacheRead: 0.3 }],
  ["haiku-5-5", { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  ["haiku", { input: 1, output: 5, cacheRead: 0.1 }],
];

export const UNKNOWN_MODEL: TokenPrice = { input: 10, output: 50, cacheRead: 1 };

export function priceFor(model: string | null | undefined): TokenPrice {
  const id = (model ?? "").toLowerCase();
  return TOKEN_PRICES.find(([key]) => id.includes(key))?.[1] ?? UNKNOWN_MODEL;
}

/** Token counts with the API's split of cache writes by lifetime, when it gave one. */
export interface PricedUsage extends QueryUsage {
  cache_creation_1h_input_tokens?: number;
}

/**
 * An estimate in USD of what `usage` cost on `model`. Cache writes without a lifetime count at the
 * 5-minute rate, as the SDK's own `costUSD` does.
 */
export function estimateCostUsd(model: string | null | undefined, usage: PricedUsage): number {
  const p = priceFor(model);
  const writes = usage.cache_creation_input_tokens ?? 0;
  const hour = Math.min(usage.cache_creation_1h_input_tokens ?? 0, writes);
  const perToken = (usage.input_tokens ?? 0) * p.input + (usage.output_tokens ?? 0) * p.output + (usage.cache_read_input_tokens ?? 0) * p.cacheRead + (writes - hour) * p.input * 1.25 + hour * p.input * 2;
  return perToken / 1_000_000;
}

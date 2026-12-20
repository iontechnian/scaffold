import type { QueryUsage } from "./session-usage.js";
import { estimateCostUsd } from "./token-prices.js";

/** An assistant message as the SDK streams it or a transcript holds it: only what the tally reads. */
interface AssistantLike {
  id?: unknown;
  model?: unknown;
  usage?: unknown;
}

/** What a tally found: the tokens, an estimate of their cost, and the last model seen. */
export interface TallyTotals {
  tokens: QueryUsage;
  costUsd: number;
  model: string | null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Adds up the `usage` of an agent's assistant messages (RUN-23), for when the SDK's result, the only
 * message that carries a query's totals, never comes: an aborted query sends none. The SDK streams a
 * message once per content block, each with the message's usage so far, so messages are kept by id
 * with each count at its highest. The cost is estimated per message from list prices
 * (`token-prices.ts`). The same tally reads a session's transcript back (`SdkAgents.sessionUsage`).
 */
export class UsageTally {
  private readonly byId = new Map<string, { model: string | null; usage: Required<QueryUsage> & { cache_creation_1h_input_tokens: number } }>();
  private anonymous = 0;
  private last: string | null = null;

  /** Takes one assistant message (`SDKAssistantMessage.message`); anything without usage is ignored. */
  add(message: unknown): void {
    if (!message || typeof message !== "object") return;
    const m = message as AssistantLike;
    if (!m.usage || typeof m.usage !== "object") return;
    const u = m.usage as Record<string, unknown>;
    const split = (u.cache_creation && typeof u.cache_creation === "object" ? u.cache_creation : {}) as Record<string, unknown>;
    const usage = {
      input_tokens: num(u.input_tokens),
      output_tokens: num(u.output_tokens),
      cache_read_input_tokens: num(u.cache_read_input_tokens),
      cache_creation_input_tokens: num(u.cache_creation_input_tokens),
      cache_creation_1h_input_tokens: num(split.ephemeral_1h_input_tokens),
    };
    const model = typeof m.model === "string" ? m.model : null;
    if (model) this.last = model;
    const id = typeof m.id === "string" && m.id ? m.id : `anonymous-${++this.anonymous}`;
    const seen = this.byId.get(id);
    if (!seen) return void this.byId.set(id, { model, usage });
    for (const k of Object.keys(usage) as (keyof typeof usage)[]) seen.usage[k] = Math.max(seen.usage[k], usage[k]);
    seen.model ??= model;
  }

  get empty(): boolean {
    return this.byId.size === 0;
  }

  totals(): TallyTotals {
    const tokens = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    let costUsd = 0;
    for (const { model, usage } of this.byId.values()) {
      tokens.input_tokens += usage.input_tokens;
      tokens.output_tokens += usage.output_tokens;
      tokens.cache_read_input_tokens += usage.cache_read_input_tokens;
      tokens.cache_creation_input_tokens += usage.cache_creation_input_tokens;
      costUsd += estimateCostUsd(model ?? this.last, usage);
    }
    return { tokens, costUsd, model: this.last };
  }
}

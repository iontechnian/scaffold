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

/** The model the CLI names on messages it made itself (an API error), not from the API. */
const SYNTHETIC = "<synthetic>";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Adds up an agent's spend per API message (RUN-23), for when the SDK's result, the only message
 * that carries a query's totals, never comes: an aborted query sends none. Messages are kept by id
 * with each count at its highest, since one message is reported several times: the SDK's assistant
 * messages, one per finished content block, carry a usage that isn't final, so `SdkAgents` also
 * feeds the stream events (`includePartialMessages`), whose `message_delta` carries the message's
 * final counts. The cost is estimated per message from list prices (`token-prices.ts`). The same
 * tally reads a transcript back (`transcript-usage.ts`), whose entries carry the final usage.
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
    const model = typeof m.model === "string" && m.model !== SYNTHETIC ? m.model : null;
    // The CLI's own messages (an API error, model `<synthetic>`, no usage) don't say what was spent on.
    if (model && Object.values(usage).some((n) => n > 0)) this.last = model;
    const id = typeof m.id === "string" && m.id ? m.id : `anonymous-${++this.anonymous}`;
    const seen = this.byId.get(id);
    if (!seen) return void this.byId.set(id, { model, usage });
    for (const k of Object.keys(usage) as (keyof typeof usage)[]) seen.usage[k] = Math.max(seen.usage[k], usage[k]);
    seen.model ??= model;
  }

  /** The message streamed under each parent (the main loop, or a subagent's tool use), for `message_delta`, which names none. */
  private readonly streaming = new Map<string, string>();

  /** Takes one stream event (`SDKPartialAssistantMessage`): `message_start` opens a message, `message_delta` gives its final counts. */
  addStreamEvent(event: unknown, parent: string | null): void {
    if (!event || typeof event !== "object") return;
    const e = event as { type?: unknown; message?: { id?: unknown }; usage?: unknown };
    const key = parent ?? "";
    if (e.type === "message_start" && e.message) {
      if (typeof e.message.id === "string") this.streaming.set(key, e.message.id);
      this.add(e.message);
    } else if (e.type === "message_delta") {
      const id = this.streaming.get(key);
      if (id) this.add({ id, usage: e.usage });
    }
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

import type { AgentRequest, AgentResult, Agents } from "./agents.js";

/**
 * The account's usage or rate limit, met by an agent (RUN-26): the API refused the agent's turn
 * (`usage_limit_reached`, the five-hour limit), so its answer isn't about the task. Nobody can answer
 * it on the task either: the runner waits until `resetsAt` and tries the stage again.
 */
export interface UsageLimit {
  /** The limit line as the agent got it ("You've hit your 5-hour limit · resets 2:40am (UTC)"), or a description. */
  message: string;
  /** When the limit resets (ISO), when the SDK or the message says. */
  resetsAt: string | null;
}

/** How long the runner waits when a limit doesn't say when it resets. */
export const DEFAULT_LIMIT_PAUSE_MS = 15 * 60_000;

/**
 * The limit line Claude itself answers with in place of a turn ("You've hit your 5-hour limit",
 * "Claude AI usage limit reached", the API's `usage_limit_reached`). Only Claude's own wording: an
 * agent's answer about another service's rate limit ("GitHub API rate limit exceeded") isn't the
 * account's limit, and taking it for one would pause and resume the same stage forever.
 */
const LIMIT_LINE = /(?:\byou'?ve hit your [^\n]*\blimit\b|\bclaude ai usage limit reached\b|\busage_limit_reached\b)/i;

/** Whether an agent's text is the limit line: short, as the synthetic message is, so a reply that only mentions a limit doesn't count. */
export const isLimitText = (text: string) => text.length < 400 && LIMIT_LINE.test(text);

/**
 * The reset time a limit line names ("resets 2:40am (UTC)", "resets 14:00"), as the next such
 * time after `now` in UTC; null when it names none, or names a time zone other than UTC.
 */
export function resetFromText(text: string, now: number): string | null {
  const m = /\bresets (?:at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([^)]+)\))?/i.exec(text);
  if (!m) return null;
  if (m[4] && !/^(?:utc|gmt|etc\/utc)$/i.test(m[4].trim())) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const half = m[3]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half === "pm" ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return null;
  const at = new Date(now);
  at.setUTCHours(hour, minute, 0, 0);
  if (at.getTime() <= now) at.setUTCDate(at.getUTCDate() + 1);
  return at.toISOString();
}

/** A unix time in seconds (the SDK's `resetsAt`) as ISO, or null. */
export const resetFromUnix = (seconds: number | null | undefined) => (typeof seconds === "number" && seconds > 0 ? new Date(seconds * 1000).toISOString() : null);

/**
 * The runner's pause for an agent limit (RUN-26): shared by every run's agents, since the limit is
 * the account's. While it holds, the runner claims nothing, drives no run and starts no agent.
 */
export class UsagePause {
  private untilMs = 0;
  private limit: UsageLimit | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** Pauses until the limit resets (or `DEFAULT_LIMIT_PAUSE_MS` from now when it doesn't say); a later reset already set stays. Answers whether it started a pause. */
  hit(limit: UsageLimit): boolean {
    const now = this.now();
    const reset = limit.resetsAt ? Date.parse(limit.resetsAt) : NaN;
    const until = Number.isFinite(reset) && reset > now ? reset : now + DEFAULT_LIMIT_PAUSE_MS;
    const started = !this.active;
    if (until > this.untilMs) this.untilMs = until;
    if (started || !this.limit) this.limit = limit;
    return started;
  }

  get active(): boolean {
    return this.untilMs > this.now();
  }

  /** When the pause ends (ISO), while it holds. */
  get until(): string | null {
    return this.active ? new Date(this.untilMs).toISOString() : null;
  }

  /** The limit that started the pause, while it holds. */
  get current(): UsageLimit | null {
    return this.active ? this.limit : null;
  }
}

/** A query that didn't start because the runner is paused for a limit. */
function pausedResult(req: AgentRequest, limit: UsageLimit): AgentResult {
  return { sessionId: req.resume ?? null, model: null, ok: false, aborted: false, error: `usage limit: ${limit.message}`, text: "", structured: null, limit, usage: req.priorUsage ?? {} };
}

/**
 * Agents that meet a limit pause the whole runner (RUN-26): a query answering `limit` starts the
 * pause, and while it holds no query starts (each answers the same limit at once), so a stage's
 * second agent or a decision agent doesn't knock on the limit again.
 */
export class PausingAgents implements Agents {
  constructor(
    private readonly inner: Agents,
    private readonly pause: UsagePause,
  ) {}

  async run(req: AgentRequest): Promise<AgentResult> {
    const current = this.pause.current;
    if (current) return pausedResult(req, current);
    const result = await this.inner.run(req);
    if (result.limit) this.pause.hit(result.limit);
    return result;
  }

  abort() {
    this.inner.abort();
  }

  sessionUsage(sessionId: string, since: string) {
    return this.inner.sessionUsage(sessionId, since);
  }
}


import type { UsageInput } from "@scaffold/runner-core";
import type { Effort } from "../config/runner-config.js";
import type { TallyTotals } from "./usage-tally.js";
import type { UsageLimit } from "./usage-limit.js";

/** One agent query: a new session, or a resumed one (a follow-up resumes the build's, runner.md §5). */
export interface AgentRequest {
  prompt: string;
  model: string;
  effort?: Effort;
  /** The session to resume; a new session when absent. */
  resume?: string | null;
  /** What the session had spent before, so the reported usage stays a session total. */
  priorUsage?: UsageInput | null;
  /** A JSON schema the final answer must match (the SDK's structured output). */
  schema?: Record<string, unknown>;
  /** At most this many turns (decision agents are short-lived, runner.md §6); unlimited when absent. */
  maxTurns?: number;
  /** Stop once this query has cost this much, in USD (the SDK's `maxBudgetUsd`: the result is then an `error_max_budget_usd`); RUN-12's budgets, set by `BudgetAgents`. */
  maxBudgetUsd?: number;
  /** No file edits and no shell (Write, Edit, NotebookEdit and Bash are taken away): a decision agent that only reads. */
  readOnly?: boolean;
  /** Whether the agent gets the scaffold MCP server (default true); decision agents don't, since the runner acts on their reply. */
  tracker?: boolean;
  /** Called once the session id is known, before the agent finishes, so a restart can resume it. An error it throws is logged, and the agent goes on. */
  onSession?: (sessionId: string) => void | Promise<void>;
  /** Stops this agent when aborted (its run's task was moved, RUN-19), as `Agents.abort()` stops every one; the result then has `aborted: true`. */
  signal?: AbortSignal;
}

export interface AgentResult {
  /** Null only when the agent failed before it started a session. */
  sessionId: string | null;
  /** The model the session reported. */
  model: string | null;
  ok: boolean;
  /** True when the runner stopped it (shutdown): the stage is left to resume, not failed. */
  aborted: boolean;
  /** Why it failed (the SDK's error subtype or the thrown error); never contains the token. */
  error: string | null;
  text: string;
  /** The answer matching `schema`, when one was asked for and given. */
  structured: unknown;
  /**
   * Set when the account's usage or rate limit stopped the agent (RUN-26): `ok` is then false and
   * the stage is left to resume once it resets (`limitSummary`), never failed or parked.
   */
  limit?: UsageLimit | null;
  /** The session's totals, for the stage's record; for a query cut short, what its streamed messages add up to (RUN-23). */
  usage: UsageInput;
}

/** Starts agents (decisions.md D72). The SDK's in `sdk-agents.ts`; tests pass a fake. */
export interface Agents {
  run(request: AgentRequest): Promise<AgentResult>;
  /** Stops every agent that is running (on shutdown); one run's agents are stopped through `AgentRequest.signal` (`ScopedAgents`). */
  abort(): void;
  /** What a session's transcript says it spent since a time (its assistant messages' usage, subagents' included, the cost estimated), or null when it isn't found: a stage a killed runner left running is closed with it (RUN-23). */
  sessionUsage(sessionId: string, since: string): Promise<TallyTotals | null>;
}

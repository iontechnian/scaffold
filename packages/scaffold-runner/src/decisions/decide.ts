import { STOPPED_DECISION, type DecisionPoint, type RunDecisionDTO } from "@scaffold/runner-core";
import type { z } from "zod";
import type { UsageInput } from "@scaffold/runner-core";
import type { UsageLimit } from "../agents/usage-limit.js";
import type { RunContext } from "../run/run-context.js";
import { rethrowTransient } from "../scaffold/transient.js";

/** Whether a query spent anything (a stopped one may not have started). */
const spent = (u: UsageInput) => Boolean((u.total_cost_usd ?? 0) > 0 || (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) > 0);

/** Turns a decision agent may take: one that only reads, and one that resolves a conflict in the worktree. */
export const DECISION_TURNS = { read: 30, write: 80 } as const;

/** How much of an invalid reply is kept on the recorded `park` (scaffold refuses payloads over 64k). */
const MAX_INVALID_REPLY = 20_000;

/** Every decision prompt starts with this, so a decision agent's request is easy to tell apart (tests, logs). */
export const DECISION_PROMPT_START = "Decision for the scaffold runner";

/**
 * How long a decision's reason is (RUN-29): the runner puts it in a comment beside the build or
 * follow-up agent's own answer, so restating that answer said everything twice (seen on SCAFF-31).
 */
export const REASON_RULE =
  "Give the reason in at most about three sentences, for the person who reads the run later: only your decision and what the person should do. Don't restate the case or the build agent's answer; the runner's comment shows it already.";

/** Clips a diff or log for a decision prompt; the agent can read the rest from the repo. */
export const clip = (text: string, max = 20_000) =>
  text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters cut; read the files themselves in the worktree)` : text || "(empty)";

/** A reply as every decision point's schema has it (runner.md §6). */
export interface DecisionReply {
  decision: string;
  reason: string;
  payload?: unknown;
}

/** One decision point's case, as each point's module builds it. */
export interface DecisionCase<R extends DecisionReply> {
  point: DecisionPoint;
  /** The case itself, in markdown. */
  body: string;
  /** What each decision means and what its payload holds, for the prompt. */
  guide: string;
  /** The JSON schema the agent's answer must match (the SDK's structured output). */
  schema: Record<string, unknown>;
  /** The reply as the runner accepts it; anything else counts as `park` (runner.md §6). */
  reply: z.ZodType<R>;
  /** Whether the agent may change files in the worktree (a conflict's `resolve`); otherwise it only reads. */
  writes?: boolean;
  /**
   * Names the case within its point (a finding's title, say), so a decision recorded before a restart
   * is reused rather than asked again: stored in the recorded payload as `case`.
   */
  key: string;
  /** Recorded decisions of this point and key at or after this time are reused; null never reuses. */
  reuseSince: string | null;
  /** Whether a recorded `park` for an agent error or an invalid reply is asked again rather than reused (a passing failure shouldn't hold for the whole round). */
  retryInvalid?: boolean;
}

/**
 * What came of asking: a valid reply other than park, a park (the agent's, or an invalid reply), or
 * the runner stopping the agent. `reused` when it is a decision recorded before, without an agent.
 */
export type Decision<R extends DecisionReply> =
  | { kind: "decided"; reply: R; record: RunDecisionDTO; reused: boolean }
  | { kind: "park"; reason: string; invalid: boolean; record: RunDecisionDTO; reused: boolean }
  /** The runner stopped the agent, or the account's usage limit did (`limit`, RUN-26): nothing to act on yet. */
  | { kind: "aborted"; limit?: UsageLimit | null };

const issues = (e: z.ZodError) => e.issues.map((i) => `${i.path.join(".") || "reply"}: ${i.message}`).join("; ");

function prompt(ctx: RunContext, c: DecisionCase<DecisionReply>): string {
  return [
    `${DECISION_PROMPT_START} (${c.point}), in the sandbox (SANDBOX=1); no person is watching.`,
    `You are a short-lived decision agent. While building ${ctx.ref} (${ctx.label}) the runner hit a judgment call, and hands you only this case. Decide, then answer with the JSON reply: the runner checks it and acts on it.`,
    c.writes
      ? `You may change files only in the task's worktree, ${ctx.worktree}, and only as your decision needs. Don't push, and don't touch the tracker or GitHub.`
      : `The task's branch is checked out in its worktree, ${ctx.worktree}: read its files there, by absolute path (your working directory is the main checkout, without the task's changes). You have no shell, can't edit and can't start subagents; don't touch the tracker or GitHub: the runner acts on your reply.`,
    "",
    c.body,
    "",
    "## Your reply",
    "",
    c.guide,
    REASON_RULE,
    "If you can't decide with confidence, or the case needs the person, answer park and say what they should decide.",
  ].join("\n");
}

/** A decision recorded before a restart for the same case, read back as a reply. */
function recorded<R extends DecisionReply>(ctx: RunContext, c: DecisionCase<R>): Exclude<Decision<R>, { kind: "aborted" }> | null {
  if (!c.reuseSince) return null;
  const since = c.reuseSince;
  const rec = (ctx.run.decisions ?? []).findLast((d) => d.point === c.point && d.decision !== STOPPED_DECISION && d.created_at >= since && (d.payload as { case?: unknown } | null)?.case === c.key);
  if (!rec) return null;
  const { case: _key, ...payload } = (rec.payload ?? {}) as Record<string, unknown>;
  if (rec.decision === "park") {
    // `invalid_reply` marks a park the runner recorded for an agent error or an invalid reply.
    const invalid = "invalid_reply" in payload;
    if (invalid && c.retryInvalid) return null;
    return { kind: "park", reason: rec.reason, invalid, record: rec, reused: true };
  }
  const parsed = c.reply.safeParse({ decision: rec.decision, reason: rec.reason, payload });
  return parsed.success ? { kind: "decided", reply: parsed.data, record: rec, reused: true } : null;
}

/**
 * Asks a decision agent (runner.md §6, D72, D76 (2)): a new, short-lived session on the decision
 * model with only the case, answering `{ decision, reason, payload }`. The reply is checked with
 * zod; an agent error or a reply that doesn't match counts as `park`. Every outcome is recorded on
 * the run (a stop as `stopped`, when the agent spent anything, RUN-23), with the agent's session, model and usage, before the caller acts on it, and
 * a decision recorded for the same case before a restart is reused instead of asked again.
 */
export async function decide<R extends DecisionReply>(ctx: RunContext, c: DecisionCase<R>): Promise<Decision<R>> {
  const again = recorded(ctx, c);
  if (again) {
    ctx.deps.log.info(`${ctx.label}: ${c.point} (${c.key}): reusing the recorded decision ${again.record.decision}`);
    return again;
  }
  const { agents, api, config, log } = ctx.deps;
  const result = await agents.run({
    prompt: prompt(ctx, c as DecisionCase<DecisionReply>),
    model: config.decisionModel,
    schema: c.schema,
    maxTurns: c.writes ? DECISION_TURNS.write : DECISION_TURNS.read,
    readOnly: !c.writes,
    tracker: false,
  });
  const meta = { session_id: result.sessionId, model: result.model, usage: result.usage };
  if (result.aborted || result.limit) {
    // What a stopped agent spent still counts for the run and its budgets (RUN-23): recorded as
    // `stopped`, which every point accepts and which is never reused as a reply.
    if (spent(result.usage))
      await api.recordDecision(ctx.run.id, { point: c.point, decision: STOPPED_DECISION, reason: result.limit ? `A usage limit stopped the decision agent before it answered: ${result.limit.message}` : "The runner stopped the decision agent before it answered.", payload: { case: c.key }, ...meta }).catch((e) => {
        rethrowTransient(e);
        log.error(`${ctx.label}: ${c.point} (${c.key}): stopped agent's spend not recorded: ${(e as Error).message}`);
      });
    return { kind: "aborted", limit: result.limit ?? null };
  }
  const record = (decision: string, reason: string, payload: unknown) =>
    api.recordDecision(ctx.run.id, { point: c.point, decision, reason: reason.slice(0, 4000), payload: { ...(payload && typeof payload === "object" ? payload : {}), case: c.key }, ...meta });
  let invalid: string;
  if (!result.ok) invalid = `the decision agent stopped with an error: ${result.error}`;
  else {
    const parsed = c.reply.safeParse(result.structured);
    if (parsed.success) {
      const reply = parsed.data;
      const rec = await record(reply.decision, reply.reason, reply.payload);
      log.info(`${ctx.label}: ${c.point} (${c.key}): ${reply.decision}`);
      if (reply.decision === "park") return { kind: "park", reason: reply.reason, invalid: false, record: rec, reused: false };
      return { kind: "decided", reply, record: rec, reused: false };
    }
    invalid = `the decision agent's reply was invalid (${issues(parsed.error)})`;
  }
  log.info(`${ctx.label}: ${c.point} (${c.key}): ${invalid}; parking`);
  // Scaffold keeps at most 64k of payload; a long invalid reply is kept clipped, as text.
  const raw = JSON.stringify(result.structured ?? null);
  const rec = await record("park", invalid, { invalid_reply: raw.length > MAX_INVALID_REPLY ? `${raw.slice(0, MAX_INVALID_REPLY)}…` : (result.structured ?? null) });
  return { kind: "park", reason: invalid, invalid: true, record: rec, reused: false };
}

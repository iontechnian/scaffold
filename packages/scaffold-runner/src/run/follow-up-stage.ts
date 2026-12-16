import { priorSessionUsage } from "../agents/session-usage.js";
import { BUILD_REPLY_SCHEMA, buildReply } from "../prompts/build-prompt.js";
import { followUpPrompt, type FollowUpReason } from "../prompts/follow-up-prompt.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";
import { rethrowTransient } from "../scaffold/transient.js";

/** The summary prefix of each kind of follow-up (`stage-summaries.ts`). */
const PREFIX: Record<FollowUpReason["kind"], string> = {
  findings: SUMMARY.findings,
  check: SUMMARY.check,
  ci: SUMMARY.ci,
  conflict: SUMMARY.catchUp,
  "changes-requested": SUMMARY.changesRequested,
  interrupted: SUMMARY.interrupted,
};

/**
 * Follow-up (runner.md §5): the same build session resumed with the findings, the failing checks,
 * a conflict with main or the person's requested changes. Findings the agent disputes park the run
 * with a `question` comment until decision agents exist (RUN-6).
 */
export async function followUpStage(ctx: RunContext, reason: FollowUpReason): Promise<void> {
  const { agents, config } = ctx.deps;
  const session = ctx.run.build_session_id;
  const prefix = PREFIX[reason.kind];
  const stage = await ctx.startStage("follow-up", { model: config.buildModel, ...(session ? { session_id: session } : {}) });
  if (!session) return await ctx.fail(stage, `${prefix}: no build session to resume`, "The run has no build session to resume for a follow-up.");
  try {
    const result = await agents.run({
      prompt: followUpPrompt(reason, ctx.worktree),
      model: config.buildModel,
      resume: session,
      priorUsage: priorSessionUsage(ctx.run.stages, session),
      schema: BUILD_REPLY_SCHEMA,
    });
    const extra = { usage: result.usage, ...(result.model ? { model: result.model } : {}) };
    if (result.aborted) return void (await stage.end("skipped", SUMMARY.restart, extra));
    if (!result.ok) return await ctx.fail(stage, `${prefix}: agent error: ${result.error}`, `The follow-up agent stopped with an error: ${result.error}`, extra);
    const reply = buildReply(result.structured);
    if (reply.status === "blocked") return await ctx.fail(stage, `${prefix}: blocked: ${reply.summary}`, `The follow-up agent stopped: ${reply.summary}`, extra);
    if (reply.disputed?.length) {
      const list = reply.disputed.map((d) => `- **${d.finding}**: ${d.reason}`).join("\n");
      return await ctx.fail(stage, `${prefix}: ${reply.disputed.length} finding(s) disputed`, `The build agent disputes review findings (decision agents, RUN-6, will settle these; until then a person does):\n\n${list}`, extra);
    }
    await stage.end("succeeded", `${prefix}: ${reply.summary}`, extra);
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `${prefix}: error: ${(e as Error).message}`);
  }
}

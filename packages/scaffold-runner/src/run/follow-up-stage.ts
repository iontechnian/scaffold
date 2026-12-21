import { priorSessionUsage } from "../agents/session-usage.js";
import { BUILD_REPLY_SCHEMA, buildReply } from "../prompts/build-prompt.js";
import { followUpPrompt, type FollowUpReason } from "../prompts/follow-up-prompt.js";
import { noteChecklist } from "./checklist.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY, limitSummary } from "./stage-summaries.js";
import type { UsageLimit } from "../agents/usage-limit.js";
import { settleDisputed, settlementComment, settlementLine } from "./disputed-findings.js";
import { rethrowTransient } from "../scaffold/transient.js";

/** The summary prefix of each kind of follow-up (`stage-summaries.ts`). */
const PREFIX: Record<FollowUpReason["kind"], string> = {
  findings: SUMMARY.findings,
  check: SUMMARY.check,
  ci: SUMMARY.ci,
  "changes-requested": SUMMARY.changesRequested,
  upheld: SUMMARY.findings,
  interrupted: SUMMARY.interrupted,
};

/**
 * Follow-up (runner.md §5): the same build session resumed with the findings, the failing checks,
 * or the person's requested changes. Findings the agent disputes go to decision agents
 * (`disputed-findings.ts`, D82 (2)); the ones they uphold go back to the same session once.
 */
export async function followUpStage(ctx: RunContext, reason: FollowUpReason): Promise<void> {
  const { agents, config } = ctx.deps;
  const session = ctx.run.build_session_id;
  const prefix = PREFIX[reason.kind];
  // Stopped by the runner: resumed as interrupted. Stopped by a usage limit: the summary keeps the
  // follow-up's prefix, so the resume sends the same prompt again and the retry counts once (RUN-26).
  const stopped = (r: { limit?: UsageLimit | null }) => (r.limit ? `${prefix}: ${limitSummary(r.limit)}` : SUMMARY.restart);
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
    if (result.aborted || result.limit) return void (await stage.end("skipped", stopped(result), extra));
    if (!result.ok) return await ctx.fail(stage, `${prefix}: agent error: ${result.error}`, `The follow-up agent stopped with an error: ${result.error}`, extra);
    const reply = buildReply(result.structured);
    if (reply.status === "blocked") return await ctx.fail(stage, `${prefix}: blocked: ${reply.summary}`, `The follow-up agent stopped: ${reply.summary}`, extra);
    await noteChecklist(ctx, reply);
    if (reply.disputed?.length) {
      const s = await settleDisputed(ctx, reply.disputed);
      if (s.aborted) return void (await stage.end("skipped", stopped(s), extra));
      if (s.parked) return await ctx.fail(stage, `${prefix}: disputed finding parked: ${s.parked}`, `The build agent disputed a review finding, and a decision agent parked it: ${s.parked}`, extra);
      // Recorded before the upheld findings go back to the agent, so a stop there loses none of it.
      const comment = settlementComment(s, ctx.label);
      ctx.note({ settled: [...(ctx.notes.settled ?? []), ...s.dismissed.map((d) => d.title), ...s.deferred.map((d) => d.title)] });
      if (ctx.run.pr) await ctx.deps.gh.comment(ctx.run.pr, comment).catch((e) => ctx.deps.log.error(`${ctx.label}: settlement not posted on the PR: ${(e as Error).message}`));
      await ctx.deps.api.addComment(ctx.ref, comment, "decision");
      let usage = result.usage;
      if (s.upheld.length) {
        // The upheld findings go back to the same session once; disputing them again parks.
        const again = await agents.run({ prompt: followUpPrompt({ kind: "upheld", findings: s.upheld }, ctx.worktree), model: config.buildModel, resume: session, priorUsage: usage, schema: BUILD_REPLY_SCHEMA });
        usage = again.usage;
        const more = { ...extra, usage };
        if (again.aborted || again.limit) return void (await stage.end("skipped", stopped(again), more));
        if (!again.ok) return await ctx.fail(stage, `${prefix}: agent error: ${again.error}`, `The follow-up agent stopped with an error: ${again.error}`, more);
        const second = buildReply(again.structured);
        if (second.status === "blocked") return await ctx.fail(stage, `${prefix}: blocked: ${second.summary}`, `The follow-up agent stopped: ${second.summary}`, more);
        await noteChecklist(ctx, second);
        if (second.disputed?.length) {
          const list = second.disputed.map((d) => `- **${d.finding}**: ${d.reason}`).join("\n");
          return await ctx.fail(stage, `${prefix}: upheld finding(s) disputed again`, `A decision agent upheld review findings the build agent disputed, and it disputes them again:\n\n${list}`, more);
        }
      }
      return void (await stage.end("succeeded", `${prefix}: ${reply.summary} (disputed: ${settlementLine(s)})`, { ...extra, usage }));
    }
    await stage.end("succeeded", `${prefix}: ${reply.summary}`, extra);
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `${prefix}: error: ${(e as Error).message}`);
  }
}

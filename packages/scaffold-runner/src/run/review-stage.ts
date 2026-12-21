import { REVIEW_REPLY_SCHEMA, findingsComment, reviewFindings } from "../review/findings.js";
import { reviewEffort } from "../review/review-effort.js";
import { reviewPrompt } from "../prompts/review-prompt.js";
import type { RunContext } from "./run-context.js";
import { stoppedSummary } from "./stage-summaries.js";
import { rethrowTransient } from "../scaffold/transient.js";

/**
 * Review (runner.md §5): a new agent that didn't write the code, at the effort D76 (3) picks,
 * answering findings as JSON, which the runner posts on the PR. Findings end the stage as failed
 * ("2 findings"), which sends the run to a follow-up; none end it as succeeded.
 */
export async function reviewStage(ctx: RunContext, reReview: boolean): Promise<void> {
  const { repo, gh, agents, config } = ctx.deps;
  const stage = await ctx.startStage("review", { model: config.reviewModel });
  try {
    const pr = ctx.run.pr;
    if (!pr) return void (await ctx.fail(stage, "no PR to review"));
    const effort = reviewEffort(await repo.changedPaths(ctx.ref), reReview, config.reviewEffort);
    const head = await repo.head(ctx.ref);
    const since = reReview ? (ctx.notes.reviewedHead ?? null) : null;
    const result = await agents.run({ prompt: reviewPrompt({ ref: ctx.ref, pr, worktree: ctx.worktree, effort, since, settled: ctx.notes.settled ?? [] }), model: config.reviewModel, effort, schema: REVIEW_REPLY_SCHEMA, onSession: async (id) => void (await stage.update({ session_id: id })) });
    const extra = { usage: result.usage, ...(result.sessionId ? { session_id: result.sessionId } : {}), ...(result.model ? { model: result.model } : {}) };
    if (result.aborted || result.limit) return void (await stage.end("skipped", stoppedSummary(result), extra));
    const findings = result.ok ? reviewFindings(result.structured) : null;
    if (!findings) return void (await ctx.fail(stage, result.error ?? "the answer had no findings list", undefined, extra));
    await gh.comment(pr, findingsComment(findings, effort, ctx.label));
    ctx.note({ findings, reviewEffort: effort, reviewedHead: head });
    if (findings.length) return void (await stage.end("failed", `${findings.length} finding${findings.length === 1 ? "" : "s"} (${effort}): ${findings.map((f) => f.title).join("; ")}`, extra));
    await stage.end("succeeded", `no findings (${effort})`, extra);
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `error: ${(e as Error).message}`);
  }
}

import { rethrowTransient } from "../scaffold/transient.js";
import { park } from "./park.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";

/** The comment for a task with nothing to build (RUN-29): one short paragraph and what the person can do. */
export const alreadyDoneComment = (ref: string, label: string, summary: string) =>
  [`**Nothing to build for ${ref}** (${label}): ${summary.trim()}`, "", "Move it to Done if you agree, or back to To Do to have the runner try again."].join("\n");

/**
 * The build agent answered `already_done` (RUN-29, decisions.md D96): the task's Done when is met
 * already, so there is nothing to check, review or hand off, and nothing for a decision agent to
 * decide. The task moved to review (the person closes it) and released, one `result` comment with
 * the agent's answer, and the run ended `closed`: not a failure and not a park. The build stage
 * accepts the answer only when nothing is unmerged (no PR, no changes off main), so no work is lost. The build stage
 * succeeded already, so a restart before the run ends comes back here. The worktree goes if git
 * removes it without force (it holds nothing to keep).
 */
export async function alreadyDone(ctx: RunContext, stored: string): Promise<void> {
  const { api, log, repo } = ctx.deps;
  const summary = ctx.notes.alreadyDone ?? stored;
  // The move first (a restart after it finds the task in review already): if the review gate
  // (evidence) refuses it, the run parks with a question naming the refusal rather than closing as
  // if the task were in review.
  if (ctx.task.status_category !== "review") {
    try {
      await api.releaseTask(ctx.ref, { status: "review" });
    } catch (e) {
      rethrowTransient(e);
      const why = (e as Error).message;
      log.info(`${ctx.label}: nothing to build, but the task couldn't move to review: ${why}`);
      ctx.note({ parkDetail: `The build agent found nothing to build: ${summary}` });
      return park(ctx, `${SUMMARY.alreadyDone}, but the task couldn't move to review: ${why}`, { question: true, short: `nothing to build, but the task couldn't move to review: ${why}` });
    }
  }
  await api.addComment(ctx.ref, alreadyDoneComment(ctx.ref, ctx.label, summary), "result");
  await api.updateRun(ctx.run.id, { status: "closed", reason: `${SUMMARY.alreadyDone}: ${summary}`.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
  log.info(`${ctx.label}: nothing to build, moved to review`);
  await repo.removeWorktree(ctx.ref).catch((e) => log.error(`${ctx.label}: removing the worktree failed: ${(e as Error).message}`));
}

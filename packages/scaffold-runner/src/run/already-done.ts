import { rethrowTransient } from "../scaffold/transient.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";

/** The comment for a task with nothing to build (RUN-29): one short paragraph and what the person can do. */
export const alreadyDoneComment = (ref: string, label: string, summary: string) =>
  [`**Nothing to build for ${ref}** (${label}): ${summary.trim()}`, "", "Move it to Done if you agree, or back to To Do to have the runner try again."].join("\n");

/**
 * The build agent answered `already_done` (RUN-29, decisions.md D96): the task's Done when is met
 * already, so there is nothing to check, review or hand off, and nothing for a decision agent to
 * decide. One `result` comment with the agent's answer, the task moved to review (the person closes
 * it) and released, and the run ended `closed`: not a failure and not a park. The build stage
 * succeeded already, so a restart before the run ends comes back here. The worktree goes if git
 * removes it without force (it holds nothing to keep).
 */
export async function alreadyDone(ctx: RunContext, stored: string): Promise<void> {
  const { api, log, repo } = ctx.deps;
  const summary = ctx.notes.alreadyDone ?? stored;
  await api.addComment(ctx.ref, alreadyDoneComment(ctx.ref, ctx.label, summary), "result");
  // The review gate (evidence) may refuse the move; the task is still released.
  await api.releaseTask(ctx.ref, { status: "review" }).catch((e) => {
    rethrowTransient(e);
    return api.releaseTask(ctx.ref).catch(() => {});
  });
  await api.updateRun(ctx.run.id, { status: "closed", reason: `${SUMMARY.alreadyDone}: ${summary}`.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
  log.info(`${ctx.label}: nothing to build, moved to review`);
  await repo.removeWorktree(ctx.ref).catch((e) => log.error(`${ctx.label}: removing the worktree failed: ${(e as Error).message}`));
}

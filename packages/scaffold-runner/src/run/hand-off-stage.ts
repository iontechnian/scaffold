import { settleChecklist } from "./checklist.js";
import type { RunContext } from "./run-context.js";
import { resultComment } from "./result-comment.js";
import { rethrowTransient } from "../scaffold/transient.js";
import { stopForTask, taskMoved } from "./task-signal.js";

const setting = async (ctx: RunContext, name: string) => (await ctx.deps.api.processSettings(ctx.task.space)).settings.find((s) => s.name === name)?.value ?? false;

/**
 * Hand-off (runner.md §5, D75), behind the gates (CI green and findings resolved, which the run's
 * stages already show; evidence when the space requires it). With the space's `runner_merges_prs`
 * on: merge, close the task, delete the branch, end the run `merged`. Off: move the task to review
 * with a `result` comment, release the lease and leave the run `waiting`. The worktree goes either
 * way; a follow-up recreates it from the PR's branch.
 */
export async function handOffStage(ctx: RunContext): Promise<void> {
  const { api, gh, repo, log } = ctx.deps;
  const stage = await ctx.startStage("hand-off");
  // Once the stage has ended, an error can't fail it (scaffold refuses a second end); it goes to
  // the runner's guard instead, and the next step (finish-hand-off) completes what is left.
  let ended = false;
  const end = async (summary: string) => {
    await stage.end("succeeded", summary);
    ended = true;
  };
  // Clean-up after the run has ended: best effort, never fails the hand-off.
  const tidy = (what: string, p: Promise<unknown>) => p.catch((e) => log.error(`${ctx.label}: ${what} failed: ${(e as Error).message}`));
  try {
    const pr = ctx.run.pr;
    if (!pr) return void (await ctx.fail(stage, "no PR to hand off"));
    const merges = await setting(ctx, "runner_merges_prs");
    const branch = await repo.branch(ctx.ref).catch(() => null);
    if (merges) {
      if ((await setting(ctx, "evidence_required_for_review")) && !(await api.evidence(ctx.ref)).some((e) => e.status === "current")) {
        return void (await ctx.fail(stage, "evidence required: the space requires evidence and the task has none", "The space requires evidence before review, and the build added none. Add evidence, then move the task back to To Do."));
      }
      // A person may have closed the task or moved it back during the run (D81 (8)): don't merge.
      const moved = taskMoved(await api.getTask(ctx.ref));
      if (moved) {
        await stage.end("skipped", `not merged: ${moved}`);
        return void (await stopForTask(ctx, moved));
      }
      // A restart after the merge but before the stage ended finds it merged already.
      if ((await gh.prStatus(pr)).state !== "MERGED") {
        try {
          await gh.merge(pr);
        } catch (e) {
          return void (await ctx.fail(stage, `merge refused: ${(e as Error).message}`));
        }
      }
      // The writes before the stage ends: one that fails now fails the stage (or, if transient,
      // leaves it running for the next poll, which finds the PR merged and carries on).
      const checklist = await settleChecklist(ctx);
      const run = await api.getRun(ctx.run.id);
      await api.updateTask(ctx.ref, { status: "done", comment: resultComment(run, ctx.ref, pr, true, checklist), comment_kind: "result", metadata: { pr } });
      await api.releaseTask(ctx.ref).catch(() => {});
      await end(`merged ${pr}`);
      await api.updateRun(ctx.run.id, { status: "merged", reason: "merged by the runner (runner_merges_prs on)" });
      ctx.deps.notes.drop(ctx.run.id);
      await tidy("removing the worktree", repo.removeWorktree(ctx.ref));
      if (branch) await tidy("deleting the branch", repo.deleteBranch(branch));
      await tidy("pulling main", repo.pullMain());
      return;
    }
    const task = await api.getTask(ctx.ref);
    // A task a person closed meanwhile keeps its status; one already in review gets no second result comment.
    if (!["review", "done", "cancelled"].includes(task.status_category)) {
      const checklist = await settleChecklist(ctx);
      const run = await api.getRun(ctx.run.id);
      try {
        await api.updateTask(ctx.ref, { status: "review", comment: resultComment(run, ctx.ref, pr, false, checklist), comment_kind: "result", metadata: { pr } });
      } catch (e) {
        return void (await ctx.fail(stage, `hand-off refused: ${(e as Error).message}`));
      }
    }
    await api.releaseTask(ctx.ref).catch(() => {});
    const removed = await repo.removeWorktree(ctx.ref).catch(() => false);
    await end(`PR handed to the person${removed ? "" : " (worktree left: git refused to remove it)"}`);
    await api.updateRun(ctx.run.id, { status: "waiting", reason: "waiting for the person to merge" });
  } catch (e) {
    if (ended) throw e;
    rethrowTransient(e);
    await ctx.fail(stage, `error: ${(e as Error).message}`);
  }
}

/**
 * A hand-off stage that succeeded before a restart, on a run still `active`: finish what the
 * hand-off meant. A merged PR closes the task (if the restart came before that) and the run;
 * otherwise the run waits.
 */
export async function finishHandOff(ctx: RunContext): Promise<void> {
  const { api, gh } = ctx.deps;
  const pr = ctx.run.pr;
  if (!pr || (await gh.prStatus(pr)).state !== "MERGED") return void (await api.updateRun(ctx.run.id, { status: "waiting", reason: "waiting for the person to merge" }));
  if (ctx.task.status_category !== "done" && ctx.task.status_category !== "cancelled") {
    await api.updateTask(ctx.ref, { status: "done", comment: resultComment(ctx.run, ctx.ref, pr, true, await settleChecklist(ctx)), comment_kind: "result", metadata: { pr } });
    await api.releaseTask(ctx.ref).catch(() => {});
  }
  await api.updateRun(ctx.run.id, { status: "merged", reason: "merged by the runner" });
  ctx.deps.notes.drop(ctx.run.id);
  // The clean-up the hand-off may not have reached; best effort.
  const { repo, log } = ctx.deps;
  try {
    const branch = (await repo.worktreeExists(ctx.ref)) ? await repo.branch(ctx.ref) : null;
    await repo.removeWorktree(ctx.ref);
    if (branch) await repo.deleteBranch(branch);
  } catch (e) {
    log.error(`${ctx.label}: clean-up after the merge failed: ${(e as Error).message}`);
  }
}

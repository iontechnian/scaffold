import type { RunContext } from "./run-context.js";
import { resultComment } from "./result-comment.js";
import { rethrowTransient } from "../scaffold/transient.js";

const setting = async (ctx: RunContext, name: string) => (await ctx.deps.api.processSettings(ctx.task.space)).settings.find((s) => s.name === name)?.value ?? false;

/**
 * Hand-off (runner.md §5, D75), behind the gates (CI green and findings resolved, which the run's
 * stages already show; evidence when the space requires it). With the space's `runner_merges_prs`
 * on: merge, close the task, delete the branch, end the run `merged`. Off: move the task to review
 * with a `result` comment, release the lease and leave the run `waiting`. The worktree goes either
 * way; a follow-up recreates it from the PR's branch.
 */
export async function handOffStage(ctx: RunContext): Promise<void> {
  const { api, gh, repo } = ctx.deps;
  const stage = await ctx.startStage("hand-off");
  try {
    const pr = ctx.run.pr;
    if (!pr) return void (await ctx.fail(stage, "no PR to hand off"));
    const merges = await setting(ctx, "runner_merges_prs");
    const branch = await repo.branch(ctx.ref).catch(() => null);
    if (merges) {
      if ((await setting(ctx, "evidence_required_for_review")) && !(await api.evidence(ctx.ref)).some((e) => e.status === "current")) {
        return void (await ctx.fail(stage, "evidence required: the space requires evidence and the task has none", "The space requires evidence before review, and the build added none. Add evidence, then move the task back to To Do."));
      }
      // A restart after the merge but before the stage ended finds it merged already.
      if ((await gh.prStatus(pr)).state !== "MERGED") {
        try {
          await gh.merge(pr);
        } catch (e) {
          return void (await ctx.fail(stage, `merge refused: ${(e as Error).message}`));
        }
      }
      await stage.end("succeeded", `merged ${pr}`);
      const run = await api.getRun(ctx.run.id);
      await api.updateTask(ctx.ref, { status: "done", comment: resultComment(run, ctx.ref, pr, true), comment_kind: "result", metadata: { pr } });
      await api.releaseTask(ctx.ref).catch(() => {});
      await api.updateRun(ctx.run.id, { status: "merged", reason: "merged by the runner (runner_merges_prs on)" });
      await repo.removeWorktree(ctx.ref);
      if (branch) await repo.deleteBranch(branch);
      await repo.pullMain().catch(() => {});
      ctx.deps.notes.drop(ctx.run.id);
      return;
    }
    const task = await api.getTask(ctx.ref);
    // A task a person closed meanwhile keeps its status; one already in review gets no second result comment.
    if (!["review", "done", "cancelled"].includes(task.status_category)) {
      const run = await api.getRun(ctx.run.id);
      try {
        await api.updateTask(ctx.ref, { status: "review", comment: resultComment(run, ctx.ref, pr, false), comment_kind: "result", metadata: { pr } });
      } catch (e) {
        return void (await ctx.fail(stage, `hand-off refused: ${(e as Error).message}`));
      }
    }
    await api.releaseTask(ctx.ref).catch(() => {});
    const removed = await repo.removeWorktree(ctx.ref);
    await stage.end("succeeded", `PR handed to the person${removed ? "" : " (worktree left: git refused to remove it)"}`);
    await api.updateRun(ctx.run.id, { status: "waiting", reason: "waiting for the person to merge" });
  } catch (e) {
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
    await api.updateTask(ctx.ref, { status: "done", comment: resultComment(ctx.run, ctx.ref, pr, true), comment_kind: "result", metadata: { pr } });
    await api.releaseTask(ctx.ref).catch(() => {});
  }
  await api.updateRun(ctx.run.id, { status: "merged", reason: "merged by the runner" });
}

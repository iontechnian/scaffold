import { lastLines } from "../exec.js";
import type { RunContext } from "./run-context.js";
import { rethrowTransient } from "../scaffold/transient.js";

/**
 * Prepare (runner.md §5): pull main, then `scripts/task/start` makes the worktree. A task that
 * already has an open PR (an earlier, parked attempt) gets a follow-up worktree on that PR's branch;
 * a worktree left by a restart or a parked attempt is used as it is. Either way an open PR on the
 * branch is recorded on the run.
 */
export async function prepareStage(ctx: RunContext): Promise<void> {
  const { repo, gh, api } = ctx.deps;
  const stage = await ctx.startStage("prepare");
  try {
    await repo.pullMain();
    let note: string;
    if (await repo.worktreeExists(ctx.ref)) {
      // Left by a restart, or by a parked attempt (park keeps it, with any unpushed commits).
      note = "worktree already there, from an earlier attempt or a restart";
    } else {
      let r = await repo.start(ctx.ref, { title: ctx.task.title });
      note = "first build";
      if (r.code === 3 && /follow-up/i.test(r.output)) {
        r = await repo.start(ctx.ref, { followUp: true, conflictOk: true });
        note = "on the open PR of an earlier attempt";
      }
      if (r.code !== 0) return void (await ctx.fail(stage, `start: ${lastLines(r.output, 1)}`, "```\n" + lastLines(r.output, 30) + "\n```"));
    }
    if (!ctx.run.pr) {
      const pr = await gh.findPr(await repo.branch(ctx.ref));
      if (pr) await api.updateRun(ctx.run.id, { pr: pr.url });
    }
    await stage.end("succeeded", `worktree ready (${note})`);
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `error: ${(e as Error).message}`);
  }
}

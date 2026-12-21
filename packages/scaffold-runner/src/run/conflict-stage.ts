import { decide } from "../decisions/decide.js";
import { mergeConflictCase } from "../decisions/merge-conflict.js";
import { rethrowTransient } from "../scaffold/transient.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY, stoppedSummary } from "./stage-summaries.js";

/**
 * A conflict with main while catching up a waiting PR (runner.md §6, D75 (3), D82 (1)): a follow-up
 * stage in which a merge-conflict decision agent, with the merge in progress in the worktree, either
 * resolves and commits it or parks it. `resolve` counts only once the runner sees the merge
 * complete (no merge in progress, nothing unmerged, main contained); then the check and a low
 * re-review follow, as for any catch-up with conflicts. Anything else fails the stage, which parks
 * the run with the decision's reason, the merge aborted.
 */
export async function conflictStage(ctx: RunContext, files: string[]): Promise<void> {
  const { repo, config } = ctx.deps;
  const stage = await ctx.startStage("follow-up", { model: config.decisionModel });
  const prefix = SUMMARY.catchUp;
  // A parked conflict leaves the worktree as it was before the merge, so the next attempt (or a
  // person) starts clean; the conflict comes back with the next merge of main.
  const abort = () => repo.abortMerge(ctx.ref).catch((e) => ctx.deps.log.error(`${ctx.label}: merge not aborted: ${(e as Error).message}`));
  try {
    const diffs = await repo.conflictCase(ctx.ref, files);
    const d = await decide(ctx, mergeConflictCase(ctx.task, ctx.worktree, files, diffs));
    if (d.kind === "aborted") return void (await stage.end("skipped", stoppedSummary(d)));
    if (d.kind === "park") {
      await abort();
      return void (await ctx.fail(stage, `${prefix}: decision park: ${d.reason}`, `A decision agent looked at the conflict with main in ${files.join(", ")} and parked it: ${d.reason}\n\nThe merge was aborted in the worktree; it comes back the next time main is merged in.`));
    }
    const state = await repo.mergeState(ctx.ref);
    if (state.inProgress || state.unmerged.length || !state.containsMain) {
      await abort();
      const left = state.unmerged.length ? `still unmerged: ${state.unmerged.join(", ")}` : state.inProgress ? "the merge isn't committed" : "the branch doesn't contain main";
      return void (await ctx.fail(stage, `${prefix}: decision resolve, but ${left}`, `A decision agent said it resolved the conflict with main (${d.reply.reason}), but ${left}. The merge was aborted in the worktree.`));
    }
    await stage.end("succeeded", `${prefix}: resolved by a decision agent: ${d.reply.reason}`);
  } catch (e) {
    rethrowTransient(e);
    // An unexpected error parks the run too, so the merge goes as well.
    await abort();
    await ctx.fail(stage, `${prefix}: error: ${(e as Error).message}`, `The conflict with main in ${files.join(", ")} couldn't be settled: ${(e as Error).message}\n\nThe merge was aborted in the worktree; it comes back the next time main is merged in.`);
  }
}

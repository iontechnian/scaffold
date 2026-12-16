import { decide } from "../decisions/decide.js";
import { mergeConflictCase } from "../decisions/merge-conflict.js";
import { rethrowTransient } from "../scaffold/transient.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";

/**
 * A conflict with main while catching up a waiting PR (runner.md §6, D75 (3), D82 (1)): a follow-up
 * stage in which a merge-conflict decision agent, with the merge in progress in the worktree, either
 * resolves and commits it or parks it. `resolve` counts only once the runner sees the merge
 * complete (no merge in progress, nothing unmerged, main contained); then the check and a low
 * re-review follow, as for any catch-up with conflicts. Anything else fails the stage, which parks
 * the run with the decision's reason.
 */
export async function conflictStage(ctx: RunContext, files: string[]): Promise<void> {
  const { repo, config } = ctx.deps;
  const stage = await ctx.startStage("follow-up", { model: config.decisionModel });
  const prefix = SUMMARY.catchUp;
  try {
    const diffs = await repo.conflictCase(ctx.ref, files);
    const d = await decide(ctx, mergeConflictCase(ctx.task, ctx.worktree, files, diffs));
    if (d.kind === "aborted") return void (await stage.end("skipped", SUMMARY.restart));
    if (d.kind === "park") return void (await ctx.fail(stage, `${prefix}: decision park: ${d.reason}`, `A decision agent looked at the conflict with main in ${files.join(", ")} and parked it: ${d.reason}`));
    const state = await repo.mergeState(ctx.ref);
    if (state.inProgress || state.unmerged.length || !state.containsMain) {
      const left = state.unmerged.length ? `still unmerged: ${state.unmerged.join(", ")}` : state.inProgress ? "the merge isn't committed" : "the branch doesn't contain main";
      return void (await ctx.fail(stage, `${prefix}: decision resolve, but ${left}`, `A decision agent said it resolved the conflict with main (${d.reply.reason}), but ${left}. The worktree is left as it is.`));
    }
    await stage.end("succeeded", `${prefix}: resolved by a decision agent: ${d.reply.reason}`);
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `${prefix}: error: ${(e as Error).message}`);
  }
}

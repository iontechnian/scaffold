import { existsSync, writeFileSync } from "node:fs";
import { lastLines } from "../exec.js";
import { prBodyFile } from "./build-stage.js";
import { conflictStage } from "./conflict-stage.js";
import { FetchError } from "../repo/repo.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";
import { rethrowTransient } from "../scaffold/transient.js";

/** The `FAIL` lines of check.mjs's output: which steps failed, in a line. */
const failedSteps = (output: string) =>
  output
    .split(/\r?\n/)
    .filter((l) => l.startsWith("FAIL"))
    .map((l) => l.replace(/^FAIL\s+/, ""))
    .join("; ") || lastLines(output, 1);

/**
 * Check (runner.md §5). First the branch is brought up to date with `origin/main` (RUN-27): GitHub
 * runs no `pull_request` workflow on a PR that conflicts with its base, so a branch behind main
 * could wait out `ciMinutes` for CI that never starts. A clean merge the runner makes itself and the
 * stage carries on; a conflict goes to the conflict stage (a merge-conflict decision agent, D82 (1)),
 * after which `nextStep` comes back here. Never a rebase or a force-push. Then `scripts/task/check` in the worktree; when it passes, `scripts/task/ship`
 * pushes the branch (opening the PR the first time, with the build agent's body, and keeping the
 * worktree for follow-ups); then `gh` waits for CI. Local checks failing or CI red go to a
 * follow-up (the summary says which); anything else that stops it parks the run.
 */
export async function checkStage(ctx: RunContext): Promise<void> {
  const { repo, gh, api, config } = ctx.deps;
  // Before the stage starts, so a conflict is recorded as the catch-up follow-up alone. A merge left
  // in progress by a restart reports the same conflicts again.
  let merge: Awaited<ReturnType<typeof repo.mergeMain>>;
  try {
    // Uncommitted changes would make git refuse the merge, and `ship` refuse the push: either way a
    // follow-up the agent fixes by committing, so it goes there before the merge is tried. Not while a
    // merge is in progress, whose unmerged files `mergeMain` reports as the conflict again.
    const dirty = (await repo.mergeState(ctx.ref)).inProgress ? [] : await repo.uncommitted(ctx.ref);
    if (dirty.length) {
      const stage = await ctx.startStage("check");
      ctx.note({ checkOutput: `The worktree has uncommitted changes (git status --porcelain):\n${lastLines(dirty.join("\n"), 20)}` });
      return void (await ctx.fail(stage, `${SUMMARY.checksFailed}: the worktree has uncommitted changes; commit them`));
    }
    merge = await repo.mergeMain(ctx.ref);
  } catch (e) {
    rethrowTransient(e);
    // A failed fetch (GitHub briefly unreachable) goes to the runner's guard, which tries the run
    // again a poll later and parks it only after repeated errors; no stage is started for it.
    if (e instanceof FetchError) throw e;
    const stage = await ctx.startStage("check");
    return void (await ctx.fail(stage, `error: main couldn't be merged in: ${(e as Error).message}`));
  }
  if (merge.result === "conflict") {
    ctx.deps.log.info(`${ctx.label}: the branch conflicts with main (${merge.conflicted.join(", ")}); asking a merge-conflict decision`);
    return conflictStage(ctx, merge.conflicted);
  }
  const stage = await ctx.startStage("check");
  try {
    if (merge.result === "merged") await stage.update({ summary: "merged main without conflicts; running the checks" });
    const check = await repo.check(ctx.ref);
    if (check.code !== 0) {
      ctx.note({ checkOutput: lastLines(check.output, 80) });
      return void (await ctx.fail(stage, `${SUMMARY.checksFailed}: ${failedSteps(check.output)}`));
    }
    let bodyFile: string | null = null;
    if (!ctx.run.pr) {
      bodyFile = prBodyFile(ctx);
      if (!existsSync(bodyFile)) writeFileSync(bodyFile, `Built by the scaffold runner (${ctx.label}). The build agent left no PR body; see the task's comments.\n`);
    }
    const ship = await repo.ship(ctx.ref, bodyFile);
    if (ship.code !== 0) {
      if (/uncommitted/i.test(ship.output)) {
        ctx.note({ checkOutput: lastLines(ship.output, 20) });
        return void (await ctx.fail(stage, `${SUMMARY.checksFailed}: the worktree has uncommitted changes; commit them`));
      }
      return void (await ctx.fail(stage, `ship failed: ${lastLines(ship.output, 1)}`, "```\n" + lastLines(ship.output, 30) + "\n```"));
    }
    const pr = ctx.run.pr ?? ship.prUrl;
    if (!pr) return void (await ctx.fail(stage, "ship printed no PR URL"));
    if (!ctx.run.pr) await api.updateRun(ctx.run.id, { pr });
    await stage.update({ summary: "checks passed, pushed; waiting for CI" });
    const ci = await gh.waitForChecks(await repo.head(ctx.ref), config.ciMinutes * 60_000);
    if (ci.green) return void (await stage.end("succeeded", ci.summary));
    if (ci.failing.length) return void (await ctx.fail(stage, ci.summary));
    await ctx.fail(stage, await unfinishedCi(ctx, pr, ci.summary));
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `error: ${(e as Error).message}`);
  }
}

/**
 * The park reason when CI didn't finish. A PR GitHub calls `CONFLICTING` gets no CI at all (it runs
 * no `pull_request` workflow on one), so that is named instead of only "no CI checks reported".
 */
async function unfinishedCi(ctx: RunContext, pr: string, summary: string): Promise<string> {
  const status = await ctx.deps.gh.prStatus(pr).catch(() => null);
  if (status?.mergeable === "CONFLICTING") return `CI didn't start: GitHub says ${pr} conflicts with main, and it runs no CI on a conflicting PR (${summary})`;
  return `CI didn't finish: ${summary}`;
}

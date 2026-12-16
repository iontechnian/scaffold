import type { RunDTO } from "@scaffold/runner-core";
import { lastLines } from "../exec.js";
import { followUpStage } from "./follow-up-stage.js";
import { park } from "./park.js";
import { RunContext, type RunnerDeps } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";

/** What a poll of a waiting run did: nothing, ended it, or made it active again (the caller drives it on). */
export type WaitingOutcome = "unchanged" | "ended" | "active";

/**
 * One poll of a waiting run (runner.md §5's waiting row, D75 (3) and (4)): merged by the person
 * closes the run and the task (unless D67's automation already did); closed unmerged closes the run
 * with a comment; moved back to To Do starts a follow-up build on the PR; behind main or in conflict
 * merges main in (the runner itself when it merges cleanly, the build session when it conflicts),
 * never force-pushing. Catching up doesn't count against the retry limit.
 */
export class WaitingRun {
  constructor(private readonly deps: RunnerDeps) {}

  async poll(run: RunDTO): Promise<WaitingOutcome> {
    const { api, gh, repo, log } = this.deps;
    if (!run.pr) return "unchanged";
    const task = await api.getTask(run.task.id);
    const ctx = new RunContext(this.deps, run, task);
    const pr = await gh.prStatus(run.pr);
    if (pr.state === "MERGED") {
      if (task.status_category !== "done" && task.status_category !== "cancelled") {
        await api.updateTask(task.ref, { status: "done", comment: `${run.pr} was merged; the runner closed ${ctx.label}.`, comment_kind: "result" });
      }
      await api.updateRun(run.id, { status: "merged", reason: "PR merged by the person" });
      await repo.deleteBranch(pr.headRefName);
      this.deps.notes.drop(run.id);
      log.info(`${ctx.label}: PR merged; run closed`);
      return "ended";
    }
    if (pr.state === "CLOSED") {
      await api.updateRun(run.id, { status: "closed", reason: "PR closed without merging" });
      await api.addComment(task.ref, `${run.pr} was closed without merging, so the runner closed ${ctx.label}. The task stays where it is; move it to To Do for a new attempt.`, "comment");
      this.deps.notes.drop(run.id);
      log.info(`${ctx.label}: PR closed; run closed`);
      return "ended";
    }
    if (task.status_category === "todo") return this.changesRequested(ctx, run);
    if (pr.mergeable === "CONFLICTING" || (await repo.isBehindMain(pr.headRefName))) return this.catchUp(ctx, run);
    return "unchanged";
  }

  /** Recreates the worktree from the PR's branch; false (and the run parked) when it can't. */
  private async worktree(ctx: RunContext): Promise<boolean> {
    const { repo } = this.deps;
    await repo.pullMain();
    if (await repo.worktreeExists(ctx.ref)) return true;
    const r = await repo.start(ctx.ref, { followUp: true, conflictOk: true });
    if (r.code === 0) return true;
    ctx.note({ parkDetail: "```\n" + lastLines(r.output, 30) + "\n```" });
    await park(ctx, `the PR's worktree couldn't be set up: ${lastLines(r.output, 1)}`);
    return false;
  }

  private async changesRequested(ctx: RunContext, run: RunDTO): Promise<WaitingOutcome> {
    const { api, config } = this.deps;
    const claim = await api.claimTask(ctx.ref, config.leaseMinutes).catch(() => null);
    if (!claim?.claimed) return "unchanged";
    await api.updateRun(run.id, { status: "active", reason: "moved back to To Do: changes requested" });
    const active = new RunContext(this.deps, await api.getRun(run.id), ctx.task);
    if (!(await this.worktree(active))) return "ended";
    const since = run.stages.findLast((s) => s.stage === "hand-off")?.ended_at ?? run.updated_at;
    await followUpStage(active, { kind: "changes-requested", pr: run.pr!, since });
    return "active";
  }

  private async catchUp(ctx: RunContext, run: RunDTO): Promise<WaitingOutcome> {
    const { api, repo } = this.deps;
    await api.updateRun(run.id, { status: "active", reason: "main moved on: bringing the PR up to date" });
    const active = new RunContext(this.deps, await api.getRun(run.id), ctx.task);
    if (!(await this.worktree(active))) return "ended";
    let merge;
    try {
      merge = await repo.mergeMain(active.ref);
    } catch (e) {
      const stage = await active.startStage("follow-up");
      await active.fail(stage, `${SUMMARY.catchUp}: error: ${(e as Error).message}`);
      return "active";
    }
    if (merge.result !== "conflict") {
      const stage = await active.startStage("follow-up");
      await stage.end("succeeded", `${SUMMARY.catchUpClean}: ${merge.result === "merged" ? "merged main without conflicts" : "already up to date"}`);
      return "active";
    }
    // The merge stays in progress in the worktree for the build session; a restart before it starts
    // finds the run handed off again, and the next poll's merge reports the same conflicts.
    await followUpStage(active, { kind: "conflict", files: merge.conflicted });
    return "active";
  }
}

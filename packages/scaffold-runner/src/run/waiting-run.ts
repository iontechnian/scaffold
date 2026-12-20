import type { RunDTO } from "@scaffold/runner-core";
import { lastLines } from "../exec.js";
import { budgetFor } from "./budget.js";
import { conflictStage } from "./conflict-stage.js";
import { followUpStage } from "./follow-up-stage.js";
import { park } from "./park.js";
import { RunContext, type RunnerDeps } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";

/** Work a waiting run needs, which the runner does in a place of its own (`WaitingRun.work`): changes requested, or main moved on. */
export type WaitingWork = "changes-requested" | "catch-up";

/** What a poll of a waiting run found: nothing to do, the run ended, or work to do. */
export type WaitingOutcome = "unchanged" | "ended" | { work: WaitingWork };

/**
 * One poll of a waiting run (runner.md §5's waiting row, D75 (3) and (4)): merged by the person
 * closes the run and the task (unless D67's automation already did); closed unmerged closes the run
 * with a comment; moved back to To Do starts a follow-up build on the PR; behind main
 * (its branch on origin lacking commits of origin/main, which a conflict also means) merges main in (the runner itself when it
 * merges cleanly, a merge-conflict decision agent when it conflicts, D82 (1)),
 * never force-pushing. Catching up doesn't count against the retry limit.
 *
 * `poll` only looks, and ends the run when it is over, so the runner can poll its waiting runs while
 * every place is taken; the work a poll finds is done by `work`, once the runner has a place for it
 * (RUN-19, D84 (2)), with that place's agents.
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
      // scripts/task/start won't build a task whose PR was closed (a finished branch gets no other build).
      await api.addComment(task.ref, `${run.pr} was closed without merging, so the runner closed ${ctx.label}. The task stays where it is. The task scripts don't build a task again once its PR is closed; for more work, create a new task.`, "comment");
      this.deps.notes.drop(run.id);
      log.info(`${ctx.label}: PR closed; run closed`);
      return "ended";
    }
    if (task.status_category === "done" || task.status_category === "cancelled") {
      await api.updateRun(run.id, { status: "closed", reason: `task ${task.status_category} with its PR still open` });
      this.deps.notes.drop(run.id);
      log.info(`${ctx.label}: task ${task.status_category}; run closed, PR left open`);
      return "ended";
    }
    if (task.status_category === "todo") return { work: "changes-requested" };
    // Only a branch really behind origin/main is caught up. GitHub's `mergeable` can say CONFLICTING
    // for a while after the branch already contains main (it is computed lazily), and a branch that
    // contains main can't conflict with it, so acting on it would catch up the same PR on every poll.
    if (await repo.isBehindMain(pr.headRefName)) return { work: "catch-up" };
    return "unchanged";
  }

  /**
   * Does the work a poll found: "active" when the run is active again (the caller drives it on),
   * "ended" when it was parked, "unchanged" when it stays waiting (the task couldn't be claimed, or
   * was moved on since the poll). The task is read again, since the poll may be a while ago.
   * Its budgets are checked as before a pipeline step (RUN-12, D85): one reached parks the run
   * rather than start the work, and its agents (the follow-up build, the merge-conflict decision)
   * are capped at what is left.
   */
  async work(run: RunDTO, kind: WaitingWork): Promise<"unchanged" | "ended" | "active"> {
    const fresh = await this.deps.api.getRun(run.id);
    if (fresh.status !== "waiting") return "unchanged";
    const task = await this.deps.api.getTask(run.task.id);
    const due = kind === "changes-requested" ? task.status_category === "todo" : !["todo", "done", "cancelled"].includes(task.status_category);
    if (!due) return "unchanged";
    const budget = await budgetFor(this.deps, fresh, `run ${fresh.attempt} of ${task.ref}`);
    const ctx = new RunContext(budget.deps, fresh, task);
    if (budget.over) {
      await park(ctx, budget.over);
      return "ended";
    }
    return kind === "changes-requested" ? this.changesRequested(ctx, fresh) : this.catchUp(ctx, fresh);
  }

  /**
   * Recreates the worktree from the PR's branch, while the run is still `waiting`: false when it
   * can't (the run is then parked). Done before the run turns `active`, so a failure or a restart
   * here leaves the run waiting and the next poll tries again.
   */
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

  /** Makes the run active again and reads it back, keeping the context's capped agents; the caller starts a stage right after, so a restart finds it. */
  private async activate(ctx: RunContext, run: RunDTO, reason: string): Promise<RunContext> {
    await this.deps.api.updateRun(run.id, { status: "active", reason });
    return new RunContext(ctx.deps, await this.deps.api.getRun(run.id), ctx.task);
  }

  private async changesRequested(ctx: RunContext, run: RunDTO): Promise<"unchanged" | "ended" | "active"> {
    const { api, config } = this.deps;
    if (!(await this.worktree(ctx))) return "ended";
    const claim = await api.claimTask(ctx.ref, config.leaseMinutes).catch(() => null);
    if (!claim?.claimed) return "unchanged";
    const since = run.stages.findLast((s) => s.stage === "hand-off")?.ended_at ?? run.updated_at;
    const active = await this.activate(ctx, run, "moved back to To Do: changes requested");
    await followUpStage(active, { kind: "changes-requested", pr: run.pr!, since });
    return "active";
  }

  private async catchUp(ctx: RunContext, run: RunDTO): Promise<"unchanged" | "ended" | "active"> {
    if (!(await this.worktree(ctx))) return "ended";
    // A merge left in progress by a restart reports the same conflicts again.
    const merge = await this.deps.repo.mergeMain(ctx.ref);
    const active = await this.activate(ctx, run, "main moved on: bringing the PR up to date");
    if (merge.result !== "conflict") {
      const stage = await active.startStage("follow-up");
      // "up-to-date": the worktree has main merged but the branch on origin doesn't (a push that
      // didn't happen before a restart); the check stage's ship pushes it.
      await stage.end("succeeded", `${SUMMARY.catchUpClean}: ${merge.result === "merged" ? "merged main without conflicts" : "main already merged in the worktree, not pushed yet"}`);
      return "active";
    }
    await conflictStage(active, merge.conflicted);
    return "active";
  }
}

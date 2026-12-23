import { alreadyDone } from "./already-done.js";
import { buildStage } from "./build-stage.js";
import { budgetFor } from "./budget.js";
import { checkStage } from "./check-stage.js";
import { conflictStage } from "./conflict-stage.js";
import { followUpStage } from "./follow-up-stage.js";
import { closeInterrupted } from "./interrupted-stage.js";
import { finishHandOff, handOffStage } from "./hand-off-stage.js";
import { nextStep } from "./next-step.js";
import { oversizedOrPark } from "./oversized.js";
import { stuckOrPark } from "./stuck.js";
import { park } from "./park.js";
import { prepareStage } from "./prepare-stage.js";
import { reviewStage } from "./review-stage.js";
import { RunContext, type RunnerDeps } from "./run-context.js";
import { stopForTask, taskMoved } from "./task-signal.js";

/**
 * Steps that start no agent and spend nothing, so the budgets aren't checked before them: closing a
 * stage a restart cut short, handing off work that already passed its checks and review, and closing
 * a run whose build found nothing to build (RUN-29).
 */
const BUDGET_FREE = new Set(["close-interrupted", "hand-off", "finish-hand-off", "already-done"]);

/**
 * Drives one active run through its stages (runner.md §5) until it is `waiting` or ended. Each step
 * is read from the run's record in scaffold (`nextStep`), so a restart carries on where the last
 * process stopped. Scaffold being unreachable propagates (the run stays as it is and the next poll
 * resumes it); every other failure inside a stage ends it as failed, which parks the run. Before
 * every other step it checks the runner's budgets per run and per task (RUN-12, D85): one reached
 * parks the task with the numbers (after a park's own reason, when one is due), and every agent of
 * the step is capped at what is left.
 */
export class RunPipeline {
  /** The ref of the task being driven, for the runner's lease renewal. */
  current: string | null = null;

  constructor(private readonly deps: RunnerDeps) {}

  async drive(runId: string, stop: () => boolean = () => false): Promise<void> {
    try {
      await this.steps(runId, stop);
    } finally {
      this.current = null;
    }
  }

  private async steps(runId: string, stop: () => boolean): Promise<void> {
    const { api, config, notes, repo } = this.deps;
    for (;;) {
      const run = await api.getRun(runId);
      if (!run.open || run.status === "waiting") return;
      const task = await api.getTask(run.task.id);
      this.current = task.ref;
      const step = nextStep(run, config.retryLimit);
      // Budgets (RUN-12, D85): read before every step that may start an agent; the agents get what is left as their cap.
      const budget = BUDGET_FREE.has(step.kind) ? { deps: this.deps, over: null } : await budgetFor(this.deps, run, `run ${run.attempt} of ${task.ref}`);
      const ctx = new RunContext(budget.deps, run, task);
      if (step.kind !== "close-interrupted" && step.kind !== "finish-hand-off") {
        // A person who closed the task or moved it back stops the run (task-signal.ts); a claim
        // would undo the move, so the lease is renewed only after this check.
        const moved = taskMoved(task);
        if (moved) return void (await stopForTask(ctx, moved));
        // Renew the lease at every stage; a task in review (catching up a waiting PR) is leased too.
        if (step.kind !== "park" && step.kind !== "already-done") await api.claimTask(task.ref, config.leaseMinutes).catch((e) => this.deps.log.error(`${ctx.label}: lease not renewed: ${(e as Error).message}`));
      }
      if (stop()) return;
      // A park already due keeps its own reason (below).
      if (budget.over && step.kind !== "park") return void (await park(ctx, budget.over));
      switch (step.kind) {
        case "close-interrupted":
          await closeInterrupted(this.deps, run, step.stage);
          break;
        case "prepare":
          await prepareStage(ctx);
          break;
        case "build":
          await buildStage(ctx, step.resume);
          break;
        case "check":
          await checkStage(ctx);
          break;
        case "review":
          await reviewStage(ctx, step.reReview);
          break;
        case "follow-up": {
          // A conflict stage cut short by a restart left the merge in progress (maybe half resolved):
          // start the merge again and ask again, rather than hand it to the build session.
          if (step.reason === "interrupted" && (await repo.worktreeExists(task.ref)) && (await repo.mergeState(task.ref)).inProgress) {
            await repo.abortMerge(task.ref);
            const merge = await repo.mergeMain(task.ref);
            if (merge.result === "conflict") {
              await conflictStage(ctx, merge.conflicted);
              break;
            }
          }
          const n = notes.get(run.id);
          const pr = run.pr ?? "the PR";
          const reason =
            step.reason === "findings"
              ? { kind: "findings" as const, pr, effort: n.reviewEffort ?? "medium", findings: n.findings ?? null }
              : step.reason === "check"
                ? { kind: "check" as const, output: n.checkOutput ?? null }
                : step.reason === "ci"
                  ? // The last check's summary: after a usage limit the last stage is the skipped follow-up.
                    { kind: "ci" as const, pr, summary: run.stages.findLast((s) => s.stage === "check")?.summary ?? "CI red" }
                  : step.reason === "changes-requested"
                    ? // As WaitingRun gave it: the person's feedback since the last hand-off.
                      { kind: "changes-requested" as const, pr, since: run.stages.findLast((s) => s.stage === "hand-off")?.ended_at ?? run.updated_at }
                    : { kind: "interrupted" as const };
          await followUpStage(ctx, reason);
          break;
        }
        case "hand-off":
          await handOffStage(ctx);
          break;
        case "finish-hand-off":
          await finishHandOff(ctx);
          return;
        case "already-done":
          await alreadyDone(ctx, step.summary);
          return;
        case "park":
          // Past a budget the park's own reason comes first, with the budget's numbers after it, and
          // no decision agent is asked (oversized or stuck): there is nothing left to spend on it.
          if (budget.over) await park(ctx, `${step.reason}; also ${budget.over}`, { question: step.question, ...(step.short ? { short: `${step.short}; also ${budget.over}` } : {}) });
          else if (step.oversized) await oversizedOrPark(ctx, step.reason, step.oversized, step.short);
          else if (step.stuck) await stuckOrPark(ctx, step.reason, step.stuck, step.short);
          else await park(ctx, step.reason, { question: step.question, short: step.short });
          return;
      }
    }
  }
}

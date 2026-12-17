import type { RunDTO } from "@scaffold/runner-core";
import { decideOverlap, type OverlapSide } from "../decisions/overlapping-tasks.js";
import type { TaskView } from "../scaffold/task-view.js";
import { rethrowTransient } from "../scaffold/transient.js";
import { budgetFor } from "./budget.js";
import { RunContext, type RunnerDeps } from "./run-context.js";

/** A task with this tag runs alone: nothing starts beside it, and it waits until nothing else is being built (D76 (1): a task that renames or moves packages). */
export const RUNS_ALONE_TAG = "runs-alone";

/** At most this many files per side go into the decision's case. */
const MAX_FILES = 200;

/**
 * Whether a run is building its task: active and not handed off yet. A waiting PR doesn't count
 * (D76 (1)), and neither does one being brought up to date or changed after its hand-off: its PR is
 * already there, and the catch-up merges main in either way.
 */
export const isBuilding = (run: RunDTO) => run.status === "active" && !run.stages.some((s) => s.stage === "hand-off" && s.status === "succeeded");

const runsAlone = (task: Pick<TaskView, "tags">) => (task.tags ?? []).includes(RUNS_ALONE_TAG);

/** Whether the next task may start, and if not, why it waits; `asked` when a decision agent ran for it (not only recorded decisions). */
export interface OverlapVerdict {
  start: boolean;
  reason: string;
  asked: boolean;
}

/**
 * The files a task touched before (runner.md §6's case): an earlier attempt's (its `metadata.files`,
 * from the briefing), the paths and docs its description names, and, for a task being built, what
 * its worktree's branch changes so far. A briefing or git failure other than scaffold being
 * unreachable leaves that part out rather than keeping the task from being decided.
 */
export async function overlapFiles(deps: RunnerDeps, task: TaskView, worktree: boolean): Promise<string[]> {
  const files = new Set<string>();
  if (worktree && (await deps.repo.worktreeExists(task.ref))) {
    for (const f of await deps.repo.changedPaths(task.ref).catch(() => [])) files.add(f);
  }
  try {
    const b = await deps.api.briefing(task.ref, 0);
    for (const f of b.files) if (f.tasks.includes(task.ref)) files.add(f.path);
    for (const p of b.mentions.paths) files.add(p);
    for (const d of b.mentions.docs) files.add(d.path);
  } catch (e) {
    rethrowTransient(e);
    deps.log.error(`${task.ref}: briefing not read for the overlap case: ${(e as Error).message}`);
  }
  return [...files].slice(0, MAX_FILES);
}

/**
 * Before the runner claims a task beside the ones it is building (RUN-19, D76 (1), D82 (4)): asks
 * the overlapping-tasks decision against each, recorded on that task's open run, and starts it only
 * when every one says `parallel`. A `runs-alone` task on either side waits without asking. One gate
 * per poll: the tasks being built and their files are read once and kept for its candidates, and a
 * decision recorded on a run for the same next task is reused until that run is handed off.
 */
export class OverlapGate {
  private readonly sides = new Map<string, Promise<{ ctx: RunContext; side: OverlapSide; over: string | null } | null>>();

  constructor(
    private readonly deps: RunnerDeps,
    private readonly building: RunDTO[],
  ) {}

  /** A run claimed during this poll is built from now on, so later candidates are asked against it too. */
  add(run: RunDTO) {
    this.building.push(run);
  }

  private side(run: RunDTO) {
    let s = this.sides.get(run.id);
    if (!s) {
      s = (async () => {
        const fresh = await this.deps.api.getRun(run.id);
        if (!isBuilding(fresh)) return null;
        const task = await this.deps.api.getTask(fresh.task.id);
        // The decision is recorded on this run, so its budgets cap the decision agent (RUN-12, D85).
        const budget = await budgetFor(this.deps, fresh, `run ${fresh.attempt} of ${task.ref}`);
        return { ctx: new RunContext(budget.deps, fresh, task), side: { task, files: await overlapFiles(this.deps, task, true) }, over: budget.over };
      })();
      this.sides.set(run.id, s);
    }
    return s;
  }

  async check(next: TaskView): Promise<OverlapVerdict> {
    if (!this.building.length) return { start: true, reason: "nothing else is being built", asked: false };
    if (runsAlone(next)) return { start: false, reason: `it is tagged ${RUNS_ALONE_TAG} and other tasks are being built`, asked: false };
    const sides = [];
    for (const run of this.building) {
      const b = await this.side(run);
      if (!b) continue;
      if (runsAlone(b.ctx.task)) return { start: false, reason: `${b.ctx.ref} is tagged ${RUNS_ALONE_TAG}`, asked: false };
      sides.push(b);
    }
    let nextSide: OverlapSide | null = null;
    let asked = false;
    for (const b of sides) {
      // Past its budget the run being built is parked at its next step; nothing is spent asking about it meanwhile.
      if (b.over) return { start: false, reason: `beside ${b.ctx.ref}: its run is past its budget and stops at its next step`, asked: false };
      nextSide ??= { task: next, files: await overlapFiles(this.deps, next, false) };
      const d = await decideOverlap(b.ctx, b.side, nextSide, b.ctx.run.opened_at);
      asked ||= d.asked;
      if (!d.parallel) return { start: false, reason: `beside ${b.ctx.ref}: ${d.reason}`, asked };
    }
    return { start: true, reason: "the overlapping-tasks decision said parallel", asked };
  }
}

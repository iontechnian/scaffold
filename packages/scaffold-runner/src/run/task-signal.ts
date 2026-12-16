import type { TaskView } from "../scaffold/task-view.js";
import type { RunContext, RunnerDeps } from "./run-context.js";

/**
 * A task's status as a signal to the runner while it works on the task (review of PR #120,
 * findings 1 and 10). During a run the task is in progress, or in review while a waiting PR is
 * caught up. A person who closes it (done, cancelled) or moves it back (To Do, Backlog) means
 * "stop": the run ends at the next step, without merging, and the lease isn't renewed, since a
 * claim would move a To Do or Backlog task back to in progress.
 *
 * Returns why the runner should stop, or null to carry on.
 */
export function taskMoved(task: Pick<TaskView, "status" | "status_category">): string | null {
  switch (task.status_category) {
    case "done":
    case "cancelled":
      return `the task was closed (${task.status}) by a person`;
    case "todo":
    case "backlog":
      return `the task was moved back to ${task.status} by a person`;
    default:
      return null;
  }
}

/**
 * Renews the lease on `ref` unless the task was moved (`taskMoved`): null when renewed, else why
 * not. Reading the task first leaves a moment in which a person's move could still be undone by the
 * claim; the next renewal, or the pipeline's next step, then sees the task in progress again.
 */
export async function renewLease(deps: RunnerDeps, ref: string): Promise<string | null> {
  const moved = taskMoved(await deps.api.getTask(ref));
  if (moved) return moved;
  await deps.api.claimTask(ref, deps.config.leaseMinutes);
  return null;
}

/**
 * Ends a run because its task was moved (`taskMoved`): a comment on the task, the lease released
 * without changing the status, the run ended `closed`. The worktree stays, with any work not pushed
 * yet; a task moved back to To Do is picked up again as a new attempt that builds on it.
 */
export async function stopForTask(ctx: RunContext, reason: string): Promise<void> {
  const { api, log } = ctx.deps;
  log.info(`${ctx.label}: stopped: ${reason}`);
  const again = ctx.task.status_category === "todo" ? " It is in To Do, so the runner picks it up again as a new attempt that builds on the worktree and PR this one left." : "";
  await api.addComment(ctx.ref, `The runner stopped ${ctx.label}: ${reason}.${again}${ctx.run.pr ? ` PR: ${ctx.run.pr}` : ""}`, "progress");
  await api.releaseTask(ctx.ref).catch(() => {});
  await api.updateRun(ctx.run.id, { status: "closed", reason: reason.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
}

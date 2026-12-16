import type { RunContext } from "./run-context.js";

/**
 * Parks a run (runner.md §5; judgment calls before RUN-6, the retry limit, anything that stops a
 * stage): a `question` comment saying what's stuck, the task moved to review and released, the run
 * ended `parked`. The worktree stays, with any work not pushed yet: the next attempt (moving the
 * task back to To Do starts one) builds on it, and a person can look at it meanwhile.
 */
export async function park(ctx: RunContext, reason: string): Promise<void> {
  const { api, log } = ctx.deps;
  const detail = ctx.notes.parkDetail;
  const body = [
    `**The runner parked ${ctx.ref}** (${ctx.label}): ${reason}`,
    ...(detail && detail !== reason ? ["", detail] : []),
    ...(ctx.run.pr ? ["", `PR: ${ctx.run.pr}`] : []),
    "",
    "Answer here, then move the task back to To Do to have the runner pick it up again.",
  ].join("\n");
  log.info(`${ctx.label}: parked: ${reason}`);
  await api.addComment(ctx.ref, body, "question");
  // The review gate (evidence) may refuse the move; the task is still released.
  await api.releaseTask(ctx.ref, { status: "review" }).catch(() => api.releaseTask(ctx.ref).catch(() => {}));
  await api.updateRun(ctx.run.id, { status: "parked", reason: reason.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
}

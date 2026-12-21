import type { RunContext } from "./run-context.js";

/** What a park asks of the person: to answer a question (a decision left to them), or to fix a problem nobody can answer on the task (RUN-26). */
export interface ParkOptions {
  /** True when there is a call for the person to make (a decision agent parked it): a `question` comment saying "Answer here". */
  question?: boolean;
}

/**
 * Parks a run (runner.md §5; judgment calls before RUN-6, the retry limit, anything that stops a
 * stage): a comment saying what's stuck, the task moved to review and released, the run ended
 * `parked`. The comment is a `question` only when the person has a call to make (`question`); a
 * failure (an agent error, a budget, a stage that couldn't run) is a `progress` comment saying what
 * to fix, since there is nothing to answer (RUN-26). The worktree stays, with any work not pushed
 * yet: the next attempt (moving the task back to To Do starts one) builds on it, and a person can
 * look at it meanwhile.
 */
export async function park(ctx: RunContext, reason: string, opts: ParkOptions = {}): Promise<void> {
  const { api, log } = ctx.deps;
  const detail = ctx.notes.parkDetail;
  const body = [
    `**The runner parked ${ctx.ref}** (${ctx.label}): ${reason}`,
    ...(detail && detail !== reason ? ["", detail] : []),
    ...(ctx.run.pr ? ["", `PR: ${ctx.run.pr}`] : []),
    "",
    opts.question
      ? "Answer here, then move the task back to To Do to have the runner pick it up again."
      : "Nothing here needs an answer: deal with the cause above (the task, the budget or the runner's setup), then move the task back to To Do to have the runner pick it up again.",
  ].join("\n");
  log.info(`${ctx.label}: parked: ${reason}`);
  await api.addComment(ctx.ref, body, opts.question ? "question" : "progress");
  // The review gate (evidence) may refuse the move; the task is still released.
  await api.releaseTask(ctx.ref, { status: "review" }).catch(() => api.releaseTask(ctx.ref).catch(() => {}));
  await api.updateRun(ctx.run.id, { status: "parked", reason: reason.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
}

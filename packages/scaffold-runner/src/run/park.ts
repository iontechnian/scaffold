import { withoutTags } from "./stage-summaries.js";
import type { RunContext } from "./run-context.js";

/** What a park asks of the person: to answer a question (a decision left to them), or to fix a problem nobody can answer on the task (RUN-26). */
export interface ParkOptions {
  /** True when there is a call for the person to make (a decision agent parked it): a `question` comment saying "Answer here". */
  question?: boolean;
  /**
   * The comment's heading when the failed stage left its full detail (`ctx.fail`), which goes under
   * it: the stage and a short reason (RUN-29), so the detail's text appears once. Without a detail
   * the heading is the reason.
   */
  short?: string;
}

/**
 * The park comment's heading and the text under it (RUN-29): each piece once, and none of the
 * runner's internal tags (`withoutTags`). The short heading needs the detail under it; a detail the
 * heading already holds isn't repeated.
 */
export function parkText(reason: string, detail: string | undefined, short?: string): { heading: string; detail: string | null } {
  const full = detail?.trim() ? withoutTags(detail.trim()) : null;
  const heading = withoutTags(full && short ? short : reason);
  return { heading, detail: full && !heading.includes(full) ? full : null };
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
  const { heading, detail } = parkText(reason, ctx.notes.parkDetail, opts.short);
  const body = [
    `**The runner parked ${ctx.ref}** (${ctx.label}): ${heading}`,
    ...(detail ? ["", detail] : []),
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

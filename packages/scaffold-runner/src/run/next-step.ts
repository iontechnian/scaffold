import type { RunDTO, RunStageDTO } from "@scaffold/runner-core";
import type { OversizedTrigger } from "../decisions/oversized-task.js";
import type { StuckTrigger } from "../decisions/stuck.js";
import { SUMMARY, asksPerson, countsAsRetry, limitedFollowUp } from "./stage-summaries.js";

/** What an active run does next, read from its recorded stages (runner.md §5's table). */
export type NextStep =
  | { kind: "close-interrupted"; stage: RunStageDTO }
  | { kind: "prepare" }
  | { kind: "build"; resume: boolean }
  | { kind: "check" }
  | { kind: "review"; reReview: boolean }
  | { kind: "follow-up"; reason: "findings" | "check" | "ci" | "changes-requested" | "interrupted" }
  | { kind: "hand-off" }
  | { kind: "finish-hand-off" }
  /** The build agent answered `already_done` (RUN-29): one comment, the task to review, the run closed; `summary` is the agent's answer as the stage stored it. */
  | { kind: "already-done"; summary: string }
  /**
   * With `oversized` (a blocked build) or `stuck` (the retry limit), a decision agent is asked first
   * (runner.md §6's oversized-task and stuck points). `question` when a decision agent left the call
   * to the person, so the park asks them (RUN-26); otherwise it reports a problem they fix. `short`
   * is the comment's heading when the failed stage left its full detail for under it (RUN-29: the
   * stage and a short reason, without the summary the detail repeats); `reason` is the run's.
   */
  | { kind: "park"; reason: string; short?: string; question?: boolean; oversized?: OversizedTrigger; stuck?: StuckTrigger };

/** The stages of the current round: those after the last hand-off (a run starts a new round when it leaves `waiting`). */
export function currentRound(stages: RunStageDTO[]): RunStageDTO[] {
  const last = stages.findLastIndex((s) => s.stage === "hand-off" && s.status === "succeeded");
  return stages.slice(last + 1);
}

/** Follow-ups in this round that count against the retry limit (findings, checks, CI; not catching up or changes the person asked for). */
export const retriesUsed = (stages: RunStageDTO[]) => currentRound(stages).filter((s) => s.stage === "follow-up" && countsAsRetry(s.summary)).length;

/**
 * Whether the run needs a review after a passing check: always before its first review; after one,
 * unless everything since was checks, hand-offs and clean merges of main (D75 (3): review again only
 * if the diff changed beyond the merge).
 */
function reviewNeeded(stages: RunStageDTO[]): { needed: boolean; reReview: boolean } {
  const lastReview = stages.findLastIndex((s) => s.stage === "review" && s.status === "succeeded");
  if (lastReview < 0) return { needed: true, reReview: stages.some((s) => s.stage === "review" && s.status === "failed") };
  const since = stages.slice(lastReview + 1);
  const unchanged = since.every((s) => s.stage === "check" || s.stage === "hand-off" || (s.stage === "follow-up" && s.status === "succeeded" && s.summary?.startsWith(SUMMARY.catchUpClean)));
  return { needed: !unchanged, reReview: true };
}

/** The next step for an active run; `retryLimit` is D76 (4)'s (two by default). */
export function nextStep(run: Pick<RunDTO, "stages" | "build_session_id">, retryLimit: number): NextStep {
  const stages = run.stages;
  const last = stages.at(-1);
  if (!last) return { kind: "prepare" };
  if (last.status === "running") return { kind: "close-interrupted", stage: last };
  const summary = last.summary ?? "";
  // The stage's name once: a summary that already starts with it (an older runner's "review failed: ...") isn't prefixed again (RUN-26).
  const failed = (why: string) => ({
    kind: "park" as const,
    reason: summary.startsWith(`${last.stage} failed`) ? summary : `${last.stage} failed: ${summary || why}`,
    short: `${last.stage} failed: ${why}`,
    ...(asksPerson(summary) ? { question: true } : {}),
  });
  const retryOr = (step: NextStep): NextStep =>
    retriesUsed(stages) >= retryLimit
      ? { kind: "park", reason: `retry limit reached (${retryLimit} follow-ups): ${summary}`, short: `retry limit reached (${retryLimit} follow-ups)`, stuck: { retryLimit, summary } }
      : step;
  switch (last.stage) {
    case "prepare":
      if (last.status === "succeeded") return { kind: "build", resume: false };
      return last.status === "skipped" ? { kind: "prepare" } : failed("the worktree couldn't be set up");
    case "build":
      if (last.status === "succeeded") {
        // "briefing: yes; already done: <how it checked>" (build-stage.ts, RUN-29): right after the
        // runner's own tag, never inside a `done` answer's free text.
        const done = new RegExp(`^(?:briefing: (?:yes|no)|resumed); ${SUMMARY.alreadyDone}: ([\\s\\S]*)$`).exec(summary);
        return done ? { kind: "already-done", summary: done[1]! } : { kind: "check" };
      }
      if (last.status === "skipped") return { kind: "build", resume: !!run.build_session_id };
      {
        // "briefing: no; blocked: <why>" (build-stage.ts): the build agent found the task too big or blocked.
        const blocked = /(?:^|; )blocked: ([\s\S]*)$/.exec(summary);
        return blocked ? { ...failed("the build agent answered blocked"), oversized: { kind: "blocked", summary: blocked[1]! } } : failed("the build agent didn't finish");
      }
    case "check":
      if (last.status === "succeeded") {
        const r = reviewNeeded(stages);
        return r.needed ? { kind: "review", reReview: r.reReview } : { kind: "hand-off" };
      }
      if (last.status === "skipped") return { kind: "check" };
      if (summary.startsWith(SUMMARY.checksFailed)) return retryOr({ kind: "follow-up", reason: "check" });
      if (summary.startsWith(SUMMARY.ciRed)) return retryOr({ kind: "follow-up", reason: "ci" });
      return failed("the checks couldn't run");
    case "review":
      if (last.status === "succeeded") return { kind: "hand-off" };
      if (last.status === "skipped") return { kind: "review", reReview: stages.slice(0, -1).some((s) => s.stage === "review" && s.status !== "skipped") };
      if (/^\d+ findings?\b/.test(summary)) return retryOr({ kind: "follow-up", reason: "findings" });
      return failed("the review agent didn't finish");
    case "follow-up":
      if (last.status === "succeeded") return { kind: "check" };
      // A follow-up a usage limit stopped is sent again with its own reason (RUN-26); one the runner stopped carries on.
      if (last.status === "skipped") return { kind: "follow-up", reason: limitedFollowUp(last.summary) ?? "interrupted" };
      return failed("the follow-up didn't finish");
    case "hand-off":
      if (last.status === "succeeded") return { kind: "finish-hand-off" };
      return last.status === "skipped" ? { kind: "hand-off" } : failed("the hand-off didn't go through");
  }
}

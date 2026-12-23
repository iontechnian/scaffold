import type { UsageLimit } from "../agents/usage-limit.js";

/**
 * How the runner words its stage summaries, which are also how it reads a run back after a restart
 * (`next-step.ts`): scaffold stores a stage's kind, status and summary, and the prefix says which
 * follow-up or failure it was.
 */
export const SUMMARY = {
  /** A follow-up for review findings; counts against the retry limit. */
  findings: "findings",
  /** A follow-up for failed local checks; counts. */
  check: "checks",
  /** A follow-up for red CI; counts. */
  ci: "CI",
  /** Bringing a waiting PR up to date with main, with conflicts the agent resolved; doesn't count, and needs a re-review. */
  catchUp: "catch-up",
  /** Bringing a waiting PR up to date with main by a clean merge; doesn't count, and needs no review. */
  catchUpClean: "catch-up (clean)",
  /** A follow-up for changes the person asked for; doesn't count. */
  changesRequested: "changes requested",
  /** A follow-up that carries on after a restart. */
  interrupted: "interrupted",
  /** A check stage whose local checks failed. */
  checksFailed: "checks failed",
  /** A check stage whose CI was red. */
  ciRed: "CI red",
  /** A stage left running by a restart, marked skipped. */
  restart: "interrupted by a restart",
  /** A stage whose agent met the account's usage limit, marked skipped and resumed once it resets (RUN-26). */
  usageLimit: "usage limit",
  /** A build stage whose agent found the task's Done when met already (RUN-29): `"briefing: yes; already done: <how it checked>"`, succeeded. */
  alreadyDone: "already done",
} as const;

/**
 * Takes the runner's internal tags out of a text meant for the person (RUN-29): the build stage's
 * `briefing: yes; ` / `briefing: no; ` and `resumed; `, which stay in stage summaries and the run's
 * reason (RUN-8 compares runs by them) but say nothing to someone reading a comment.
 */
export const withoutTags = (text: string) => text.replace(/(^|: |; )(?:briefing: (?:yes|no)|resumed); /g, "$1");

/** The summary of a stage skipped for a usage limit. */
export const limitSummary = (limit: UsageLimit) => `${SUMMARY.usageLimit}: ${limit.message}${limit.resetsAt ? ` (resets ${limit.resetsAt})` : ""}`;

/**
 * The follow-ups whose prompt a usage limit's resume sends again (RUN-26): the skipped stage's
 * summary keeps its prefix (`"findings: usage limit: ..."`), since the prompt may never have reached
 * the session (the pause answers at once). Catch-ups are resumed as interrupted, as before.
 */
export const RESUMED_AFTER_LIMIT = { [SUMMARY.findings]: "findings", [SUMMARY.check]: "check", [SUMMARY.ci]: "ci", [SUMMARY.changesRequested]: "changes-requested" } as const;

/** The follow-up a limit-skipped follow-up's summary names (`RESUMED_AFTER_LIMIT`), or null. */
export function limitedFollowUp(summary: string | null): (typeof RESUMED_AFTER_LIMIT)[keyof typeof RESUMED_AFTER_LIMIT] | null {
  if (!summary) return null;
  for (const [prefix, reason] of Object.entries(RESUMED_AFTER_LIMIT)) if (summary.startsWith(`${prefix}: ${SUMMARY.usageLimit}:`)) return reason;
  return null;
}

/** The summary of a stage whose agent the runner stopped (`aborted`) or a usage limit stopped. */
export const stoppedSummary = (result: { limit?: UsageLimit | null }) => (result.limit ? limitSummary(result.limit) : SUMMARY.restart);

/** Fits a summary into the stage's 500 characters. */
export const fit = (s: string, max = 500) => {
  const one = s.replace(/\s+/g, " ").trim() || "-";
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/**
 * What a failed stage's summary says after its prefix when the call is the person's, so the park
 * asks them a question (RUN-26): a decision agent left it to them, or a build or follow-up agent
 * stopped as blocked (`"briefing: no; blocked: <why>"`, `"findings: blocked: <why>"`), which usually
 * needs their answer. Any other failure (an agent error, a stage that couldn't run) has nothing for
 * them to answer.
 */
export const PERSON_CALLS = ["decision park:", "disputed finding parked:", "upheld finding(s) disputed again", "blocked:"] as const;

/** Whether a failed stage's summary is a call for the person (`PERSON_CALLS`), after a `: ` or `; `. */
export const asksPerson = (summary: string | null) => !!summary && PERSON_CALLS.some((m) => summary.includes(`: ${m}`) || summary.includes(`; ${m}`));

/** Whether a follow-up's summary counts against the retry limit (D76 (4)). */
export const countsAsRetry = (summary: string | null) =>
  !!summary && [SUMMARY.findings, SUMMARY.check, SUMMARY.ci].some((p) => summary.startsWith(`${p}:`)) && limitedFollowUp(summary) === null;

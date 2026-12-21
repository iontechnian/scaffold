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
} as const;

/** The summary of a stage skipped for a usage limit. */
export const limitSummary = (limit: UsageLimit) => `${SUMMARY.usageLimit}: ${limit.message}${limit.resetsAt ? ` (resets ${limit.resetsAt})` : ""}`;

/** The summary of a stage whose agent the runner stopped (`aborted`) or a usage limit stopped. */
export const stoppedSummary = (result: { limit?: UsageLimit | null }) => (result.limit ? limitSummary(result.limit) : SUMMARY.restart);

/** Fits a summary into the stage's 500 characters. */
export const fit = (s: string, max = 500) => {
  const one = s.replace(/\s+/g, " ").trim() || "-";
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/**
 * What a failed stage's summary says after its prefix when a decision agent left the call to the
 * person, so the park asks them a question (RUN-26); any other failure (an agent error, a stage that
 * couldn't run) has nothing for them to answer.
 */
export const DECISION_PARKS = ["decision park:", "disputed finding parked:", "upheld finding(s) disputed again"] as const;

/** Whether a failed stage's summary is a decision left to the person (`DECISION_PARKS`). */
export const asksPerson = (summary: string | null) => !!summary && DECISION_PARKS.some((m) => summary.includes(`: ${m}`));

/** Whether a follow-up's summary counts against the retry limit (D76 (4)). */
export const countsAsRetry = (summary: string | null) =>
  !!summary && [SUMMARY.findings, SUMMARY.check, SUMMARY.ci].some((p) => summary.startsWith(`${p}:`));

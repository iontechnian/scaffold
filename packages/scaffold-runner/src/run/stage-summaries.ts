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
} as const;

/** Fits a summary into the stage's 500 characters. */
export const fit = (s: string, max = 500) => {
  const one = s.replace(/\s+/g, " ").trim() || "-";
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

/** Whether a follow-up's summary counts against the retry limit (D76 (4)). */
export const countsAsRetry = (summary: string | null) =>
  !!summary && [SUMMARY.findings, SUMMARY.check, SUMMARY.ci].some((p) => summary.startsWith(`${p}:`));

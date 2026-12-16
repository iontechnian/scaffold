/**
 * A run's statuses (docs/suite/runner.md §5, decisions.md D75 (3), D78): `active` while the runner
 * works on it, `waiting` while its handed-over PR waits for the person (it doesn't count against the
 * runner's concurrency), and four endings. Open runs are the ones a runner resumes after a restart.
 */
export const RUN_STATUSES = ["active", "waiting", "merged", "closed", "parked", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** The statuses of a run that isn't over: a runner lists these to carry on after a restart. */
export const OPEN_RUN_STATUSES = ["active", "waiting"] as const satisfies readonly RunStatus[];

/** The statuses that end a run. */
export const RUN_ENDINGS = ["merged", "closed", "parked", "failed"] as const satisfies readonly RunStatus[];
export type RunEnding = (typeof RUN_ENDINGS)[number];

/** Whether a run is still going. Open runs move between `active` and `waiting` and into an ending; an ended run never changes (another attempt is a new run). */
export const isOpenRun = (status: string) => (OPEN_RUN_STATUSES as readonly string[]).includes(status);

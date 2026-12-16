/**
 * A run's stages (docs/suite/runner.md §5), in the order the runner usually takes them; check,
 * review and follow-up repeat until the gates pass. Waiting is a run status, not a stage.
 */
export const RUN_STAGES = ["prepare", "build", "check", "review", "follow-up", "hand-off"] as const;
export type RunStageKind = (typeof RUN_STAGES)[number];

/** A stage's statuses: `running` until the runner records how it ended. */
export const RUN_STAGE_STATUSES = ["running", "succeeded", "failed", "skipped"] as const;
export type RunStageStatus = (typeof RUN_STAGE_STATUSES)[number];

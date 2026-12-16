/**
 * What the runner module takes from other modules (decisions.md D5, D74), supplied by the
 * composition with `withNeeds(runnerModule, { ... })`. Nothing yet: Tasker's spaces are reached
 * through `space://` links and its tasks through services passed in at call time. Later tasks add
 * optional ports here (e.g. placing a run's entries in its task's history, as GitHub's
 * `subjectActivity`).
 */
export interface RunnerNeeds {}

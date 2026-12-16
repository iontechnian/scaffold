import type { SubjectActivityPort } from "./subject-activity.port.js";

/**
 * What the runner module takes from other modules (decisions.md D5, D74), supplied by the
 * composition with `withNeeds(runnerModule, { ... })`. Everything is optional, so `runnerModule` can
 * be loaded bare: Tasker's spaces are reached through `space://` links and its tasks through
 * `task://` links and services passed in at call time.
 */
export interface RunnerNeeds {
  /**
   * Places a run's entries in its task's history (Tasker's `TaskerSubjectActivity`, RUN-4). Without
   * it they are logged under the task's `task://` subject only.
   */
  subjectActivity?: SubjectActivityPort;
}

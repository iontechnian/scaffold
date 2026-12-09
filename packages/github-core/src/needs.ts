import type { SubjectActivityPort } from "./subject-activity.port.js";

/**
 * What GitHub takes from other modules (decisions.md D5, D62), supplied by the composition with
 * `withNeeds(githubModule, { ... })`. Everything is optional, so `githubModule` can be loaded bare.
 */
export interface GitHubNeeds {
  /**
   * Places pull request entries in the linked task's history (Tasker's `TaskerSubjectActivity`).
   * Without it they are logged under their subject only. Used from GH-5 on.
   */
  subjectActivity?: SubjectActivityPort;
}

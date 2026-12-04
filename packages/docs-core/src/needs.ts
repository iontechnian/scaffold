import type { SubjectActivityPort } from "./entities/attachment/subject-activity.port.js";
import type { DocKind } from "./entities/doc/doc-kind.js";

/**
 * What Docs takes from other modules (decisions.md D5), supplied by the composition with
 * `withNeeds(docsModule, { ... })`. Everything is optional, so `docsModule` can be loaded bare.
 */
export interface DocsNeeds {
  /** Doc kinds other modules own (diagram-core's `diagram`), added to Docs' `markdown` and `file`. */
  kinds?: readonly DocKind[];
  /**
   * Places attach and detach entries in their subject's history (Tasker's `TaskerSubjectActivity`:
   * a task's `task_id` and `space_id`, a list's `space_id`; D60). Without it they are logged under the doc or asset only.
   */
  subjectActivity?: SubjectActivityPort;
}

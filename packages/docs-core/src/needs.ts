import type { SubjectActivityPort } from "./entities/attachment/subject-activity.port.js";
import type { BlockKind } from "./entities/block/block-kind.js";
import type { TaskListPort } from "./entities/block/task-list.port.js";
import type { DocKind } from "./entities/doc/doc-kind.js";

/**
 * What Docs takes from other modules (decisions.md D5), supplied by the composition with
 * `withNeeds(docsModule, { ... })`. Everything is optional, so `docsModule` can be loaded bare.
 */
export interface DocsNeeds {
  /** Doc kinds other modules own (diagram-core's `diagram`), added to Docs' `markdown` and `file`. */
  kinds?: readonly DocKind[];
  /**
   * Block kinds other modules own (diagram-core's `diagram`, DOCS-18), read in markdown pages
   * (docs.md §10.2). Pass the same list to every scope, as the composition does.
   */
  blocks?: readonly BlockKind[];
  /**
   * Places attach and detach entries in their subject's history (Tasker's `TaskerSubjectActivity`:
   * a task's `task_id` and `space_id`, a list's `space_id`; D61). Without it they are logged under the doc or asset only.
   */
  subjectActivity?: SubjectActivityPort;
  /**
   * Checks and lists the tasks of a page's tasks blocks as the reader (Tasker's `TaskerTaskList`,
   * docs.md §10.2). Without it, tasks blocks are kept as text, not checked, and read as unavailable.
   */
  taskList?: TaskListPort;
}

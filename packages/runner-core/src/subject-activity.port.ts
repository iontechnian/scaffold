import type { Db as PlatformDb } from "@scaffold/platform-core";

/** The activity columns that place an entry in a subject's history (Tasker: the task and its space). */
export interface SubjectActivityColumns {
  task_id?: string;
  space_id?: string;
}

/**
 * What the runner module needs from the module that owns a task (decisions.md D74, D78): the
 * activity columns that put a run's entries ("build succeeded in run 2 of WEB-12") into the task's
 * history, while the entry's subject stays the task's `task://tsk_...` link. Tasker's
 * `TaskerSubjectActivity` implements it, as for GitHub's pull requests (D62), and the server passes it
 * in through `RunnerNeeds.subjectActivity`. Declared here, not imported, so runner-core never depends
 * on tasker-core. `db` is the mutation's transaction; `{}` for a subject it doesn't place.
 */
export interface SubjectActivityPort {
  columns(db: PlatformDb<any>, subject: string): Promise<SubjectActivityColumns>;
}

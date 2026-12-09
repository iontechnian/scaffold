import type { Db as PlatformDb } from "@scaffold/platform-core";

/** The activity columns that place an entry in a subject's history (Tasker: the task and its space). */
export interface SubjectActivityColumns {
  task_id?: string;
  space_id?: string;
}

/**
 * What GitHub needs from the module that owns a task (docs/suite/github.md §1, decisions.md D62):
 * the activity columns that put a pull request's entries ("PR #42 merged") into the task's history,
 * while the entry's subject stays the task's `task://tsk_...` link. Tasker's `TaskerSubjectActivity`
 * implements it (as for Docs' attachments, D38) and the server passes it in through
 * `GitHubNeeds.subjectActivity`. Declared here, not imported, so github-core never depends on
 * tasker-core or docs-core. `db` is the mutation's transaction; `{}` for a subject it doesn't place.
 */
export interface SubjectActivityPort {
  columns(db: PlatformDb<any>, subject: string): Promise<SubjectActivityColumns>;
}

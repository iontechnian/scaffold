import type { Db as PlatformDb } from "@scaffold/platform-core";

/** The activity columns that place an entry in a subject's history (Tasker: the task and its space). */
export interface SubjectActivityColumns {
  task_id?: string;
  space_id?: string;
}

/**
 * What Docs needs from the module that owns an attachment's subject (decisions.md D38): the activity
 * columns that put an attach or detach entry into that subject's history, so `get_task`'s recent
 * activity and `get_activity`'s task filter show it while the entry's `subject` stays the doc or
 * asset. Tasker implements it (`TaskerSubjectActivity`, by scheme: tasks and lists, D61) and the server's composition passes it in
 * through `DocsNeeds.subjectActivity`. `subject` is a stable link (`task://tsk_...`, `list://lst_...`); `db` is the
 * mutation's transaction. Return `{}` for a subject the module doesn't place.
 */
export interface SubjectActivityPort {
  columns(db: PlatformDb<any>, subject: string): Promise<SubjectActivityColumns>;
}

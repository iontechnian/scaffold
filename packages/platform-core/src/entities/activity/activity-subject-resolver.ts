/** The task and space columns of one activity row. */
export interface ActivitySubjectIds {
  task_id: string | null;
  space_id: string | null;
}

/** How one activity row's task and space are shown to callers. */
export interface ActivitySubjectLabels {
  /** e.g. "WEB-12", or null when the entry isn't about a task. */
  task_ref: string | null;
  /** The space key, e.g. "WEB". */
  space: string | null;
}

/**
 * Port through which `ActivityService` resolves the task and space an activity entry is about,
 * without platform-core knowing about tasks or spaces. Declared here, implemented by the Tasker
 * module and passed in by its composition root. Implementations hold their own database handle
 * (the service only reads, outside any transaction).
 */
export interface ActivitySubjectResolver {
  /** A task reference from a `get_activity` filter (ref or id) to the stored `task_id`; throws NOT_FOUND with a hint. */
  taskId(ref: string): Promise<string>;
  /** A space reference from a `get_activity` filter (key, name or id) to the stored `space_id`; throws NOT_FOUND with a hint. */
  spaceId(ref: string): Promise<string>;
  /** Labels for each row, in the same order. */
  label(rows: ActivitySubjectIds[]): Promise<ActivitySubjectLabels[]>;
}

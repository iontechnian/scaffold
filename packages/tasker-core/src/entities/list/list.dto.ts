export interface MilestoneProgress {
  done: number;
  total: number;
}

export interface ListDTO {
  id: string;
  space: string;
  name: string;
  description: string | null;
  open_tasks?: number;
  /** Whether the list is a milestone (SCAFF-3): a list with a header, a due date and progress. */
  milestone: boolean;
  /** The list's due date as an ISO timestamp, or null (SCAFF-3). */
  due_at: string | null;
  /** Milestones only: the list's top-level, non-archived tasks, `done` of `total` (cancelled ones count in neither). */
  progress?: MilestoneProgress;
  /** The folder the list sits in (TASKER-15); absent when it sits directly in its space. */
  folder?: { id: string; name: string };
}

/**
 * The list entity's part of SpaceDTO (filled by `ArchivedListsSpacePart`, TASKER-44): how many of the
 * space's lists are archived, so they can be found and restored (update_list `archived: false`).
 * Present only when there is at least one, so a space without archived lists looks as before.
 */
export interface ArchivedListsPart {
  archived_lists?: number;
}

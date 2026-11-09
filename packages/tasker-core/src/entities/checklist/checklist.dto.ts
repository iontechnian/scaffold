export interface ChecklistProgress {
  done: number;
  total: number;
}

export interface ChecklistItemDTO {
  id: string;
  index: number;
  text: string;
  checked: boolean;
  checked_by: string | null;
  checked_at: string | null;
}

/** What checklists add to a task summary (see TaskSummary). */
export interface ChecklistSummaryPart {
  /** Checklist progress; present only when the task has checklist items. */
  checklist?: ChecklistProgress;
}

/** What checklists add to a task's details (see TaskDetail). */
export interface ChecklistDetailPart {
  /** Checklist items in order; `index` is the 1-based number edit_checklist accepts. */
  checklist: ChecklistItemDTO[];
}

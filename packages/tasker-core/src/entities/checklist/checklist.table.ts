export interface ChecklistItemsTable {
  id: string;
  task_id: string;
  text: string;
  position: number;
  /** 0 or 1. */
  checked: number;
  checked_by: string | null;
  checked_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

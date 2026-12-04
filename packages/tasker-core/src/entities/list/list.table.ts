export interface ListsTable {
  id: string;
  space_id: string;
  name: string;
  description: string | null;
  /** The folder the list sits in (TASKER-15); null when it sits directly in its space. */
  folder_id: string | null;
  /** 1 when the list is a milestone (SCAFF-3), else 0. */
  milestone: number;
  /** The milestone's due date, an ISO timestamp (SCAFF-3); null when it has none. */
  due_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

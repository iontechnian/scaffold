export interface ListsTable {
  id: string;
  space_id: string;
  name: string;
  description: string | null;
  /** The folder the list sits in (TASKER-15); null when it sits directly in its space. */
  folder_id: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

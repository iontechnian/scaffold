export interface ListsTable {
  id: string;
  space_id: string;
  name: string;
  description: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

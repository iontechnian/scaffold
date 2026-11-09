export interface SpacesTable {
  id: string;
  key: string;
  name: string;
  description: string | null;
  next_task_number: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

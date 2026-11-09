export interface TasksTable {
  id: string;
  space_id: string;
  list_id: string;
  parent_id: string | null;
  number: number;
  title: string;
  description: string | null;
  status_id: string;
  priority: number | null;
  due_at: string | null;
  start_at: string | null;
  estimate_minutes: number | null;
  position: number;
  metadata: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  archived_at: string | null;
  version: number;
}

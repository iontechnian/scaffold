export interface ActivityTable {
  id: string;
  task_id: string | null;
  space_id: string | null;
  actor_id: string;
  via: string | null;
  action: string;
  summary: string;
  changes: string | null;
  created_at: string;
}

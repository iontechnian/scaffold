export interface ActivityTable {
  id: string;
  task_id: string | null;
  space_id: string | null;
  /** The URI of what the entry is about (`task://tsk_...`, `doc://arch/overview`); null on rows written before PLAT-4. */
  subject: string | null;
  actor_id: string;
  via: string | null;
  action: string;
  summary: string;
  changes: string | null;
  created_at: string;
}

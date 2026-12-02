export interface ActivityDTO {
  id: string;
  task_ref: string | null;
  space: string | null;
  /** The URI of what the entry is about, e.g. "task://tsk_..." or "doc://arch/overview"; null on older entries. */
  subject: string | null;
  actor: string;
  /** The connection that performed this on the actor's behalf, when different from the actor. */
  via: string | null;
  action: string;
  summary: string;
  changes: Record<string, [unknown, unknown]> | null;
  created_at: string;
}

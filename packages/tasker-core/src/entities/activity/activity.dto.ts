export interface ActivityDTO {
  id: string;
  task_ref: string | null;
  space: string | null;
  actor: string;
  /** The connection that performed this on the actor's behalf, when different from the actor. */
  via: string | null;
  action: string;
  summary: string;
  changes: Record<string, [unknown, unknown]> | null;
  created_at: string;
}

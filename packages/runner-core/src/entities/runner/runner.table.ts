/**
 * `runners`: one row per registered runner (docs/suite/runner.md §7, decisions.md D74). `name` is
 * unique and lowercase; `actor_id` is the actor whose token registered it, the only one whose
 * heartbeats it accepts. `last_heartbeat_at` decides online or offline (`runner-status.ts`).
 */
export interface RunnersTable {
  /** `rnr_...` */
  id: string;
  name: string;
  version: string;
  /** The sandbox it runs in (a definition's name from RUN-9; free text until then). */
  sandbox: string | null;
  /** The version of that definition it was made from (RUN-9, D83 (6)), or null when not reported. */
  sandbox_version: number | null;
  /** The budget per run it reported (RUN-12, D85), in micro-dollars; null when it has none. */
  run_budget_micros: number | null;
  /** The budget per task (over all its runs) it reported, in micro-dollars; null when it has none. */
  task_budget_micros: number | null;
  actor_id: string;
  registered_at: string;
  /** When its name, version, sandbox, sandbox version or budgets last changed (registration), not its heartbeats. */
  updated_at: string;
  last_heartbeat_at: string;
}

/**
 * `runner_spaces`: the spaces a runner works in (docs/suite/runner.md §4, decisions.md D74), one row
 * per runner and space. Only admins assign and unassign them. A space may be assigned to several
 * runners: the task leases keep them from taking the same task.
 */
export interface RunnerSpacesTable {
  /** `rnr_...` */
  runner_id: string;
  /** Tasker's space id (`spc_...`), from the `space://` link's stable form. */
  space_id: string;
  assigned_by: string;
  assigned_at: string;
}

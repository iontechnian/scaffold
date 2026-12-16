/**
 * What the released-work listing reads from Tasker at call time (decisions.md D73, D74), typed
 * structurally so runner-core never imports tasker-core: the route passes its request's merged
 * services, so Tasker's own checks and order apply. A space's ready `todo` tasks, and its process
 * settings (for `runner_merges_prs`).
 */
export interface WorkTaskerServices {
  tasks: {
    queryTasks(input: { space: string; status: string[]; ready_only: true; limit: number }): Promise<{ tasks: readonly TaskSummarySource[] }>;
  };
  processSettings: {
    getProcessSettings(input: { space: string }): Promise<{ settings: readonly { name: string; value: boolean }[] }>;
  };
}

/** The fields of Tasker's task summary the listing reads (`status_category` to check the release) and passes on. */
export interface TaskSummarySource extends ReleasedTaskSource {
  status_category: string;
}

/** The fields of Tasker's task summary the listing passes on. */
export interface ReleasedTaskSource {
  ref: string;
  id: string;
  title: string;
  status: string;
  priority: string | null;
  due_at: string | null;
  assignees: string[];
  parent_ref: string | null;
  lease_owner: string | null;
  updated_at: string;
}

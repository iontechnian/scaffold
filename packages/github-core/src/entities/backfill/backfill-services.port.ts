/**
 * What the backfill reads from Tasker at run time (GH-9), typed structurally so github-core never
 * imports tasker-core (D62), as the automation's `AutomationTaskerServices`: the CLI passes its
 * handle's merged services. Tasks are listed per space, then read one by one for `metadata`, which
 * summaries don't carry.
 */
export interface BackfillTaskerServices {
  tasks: {
    queryTasks(input: { space: string; include_closed: true; sort: "priority"; limit: number; offset: number }): Promise<{ tasks: readonly { ref: string }[]; total: number; has_more: boolean }>;
    getTask(input: { task: string; comments: "none"; activity: false }): Promise<{ id: string; ref: string; metadata: Record<string, unknown> | null }>;
  };
}

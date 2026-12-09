/**
 * What the PR automation calls on Tasker's services at run time (github.md §7, decisions.md D67),
 * typed structurally so github-core never imports tasker-core (D62). `runPrAutomation` passes the
 * merged services of a handle acting as the `github` persona, so every hook, check (the evidence
 * gate) and activity entry of a normal move applies.
 */
export interface AutomationTaskerServices {
  tasks: {
    getCompact(id: string): Promise<{ ref: string; status_category: string; version: number }>;
  };
  taskWrites: {
    updateTask(input: { task: string; status: string; expected_version: number; comment: string; comment_kind: "comment"; detail: "compact" }): Promise<unknown>;
  };
  comments: {
    addComment(input: { task: string; body: string; kind: "comment" }): Promise<unknown>;
  };
  processSettings: {
    getProcessSettings(input: { space: string }): Promise<{ settings: readonly { name: string; value: boolean }[] }>;
  };
}

/**
 * What the briefing reads from Tasker at call time (RUN-8, decisions.md D74), typed structurally so
 * runner-core never imports tasker-core: the route passes its request's merged services, so Tasker's
 * own checks apply and get_task's enrichers (GitHub's `pull_requests`, Docs' `attachments`) are
 * filled when those modules are loaded.
 */
export interface BriefingTaskerServices {
  tasks: {
    getTask(input: { task: string; comments: string; activity: false }): Promise<BriefingTaskSource>;
    queryTasks(input: { space: string; status: string[]; sort: "updated"; limit: number }): Promise<{ tasks: readonly { ref: string; status_category: string }[] }>;
  };
}

/** A task link as get_task gives it (parent, subtasks, dependencies). */
export interface BriefingTaskLinkSource {
  ref: string;
  title: string;
  status: string;
  status_category: string;
}

/** The fields of get_task the briefing reads. */
export interface BriefingTaskSource {
  ref: string;
  id: string;
  title: string;
  space: string;
  list: string;
  status: string;
  status_category: string;
  priority: string | null;
  description: string | null;
  metadata: Record<string, unknown> | null;
  parent: BriefingTaskLinkSource | null;
  subtasks: readonly BriefingTaskLinkSource[];
  depends_on: readonly BriefingTaskLinkSource[];
  comments: readonly { author: string; kind: string; body: string; created_at: string }[];
  /** Docs' attachments, when Docs is loaded. */
  attachments?: readonly { uri: string; kind: string; title: string | null }[];
  /** GitHub's linked pull requests, when GitHub is loaded. */
  pull_requests?: readonly { url: string; repo: string; number: number; title: string; state: "open" | "closed" | "merged"; draft: boolean }[];
}

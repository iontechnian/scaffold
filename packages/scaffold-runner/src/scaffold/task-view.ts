/**
 * The parts of Tasker's task detail (`GET /api/tasks/:ref`) the runner reads, typed structurally so
 * the runner doesn't depend on tasker-core.
 */
export interface TaskView {
  ref: string;
  id: string;
  title: string;
  description: string | null;
  /** The space's key. */
  space: string;
  status: string;
  status_category: "backlog" | "todo" | "in_progress" | "review" | "done" | "cancelled";
  /** The task's list (`lst_...`), where a deferred finding's task goes. */
  list_id?: string;
  lease_owner?: string | null;
  /** Its tags; `runs-alone` keeps the runner from building anything beside it (RUN-19). */
  tags?: string[];
  /** Its subtasks, which a `split` adds to. */
  subtasks?: { ref: string; title: string }[];
  /** Its checklist, in order (RUN-25: ticked by the build agent, or by the runner at hand-off). */
  checklist?: ChecklistItemView[];
  comments?: { author: string; kind: string; body: string; created_at: string }[];
}

/** A checklist item as the task detail lists it; `index` is 1-based. */
export interface ChecklistItemView {
  id: string;
  index: number;
  text: string;
  checked: boolean;
}

/** A claim's answer (`POST /api/tasks/:ref/claim`): the task, or null when someone else holds it or it isn't ready. */
export interface ClaimView {
  claimed: { ref: string; status_category: string } | null;
  message: string;
}

/** A process setting as `GET /api/spaces/:space/process` lists it. */
export interface ProcessSettingsView {
  space: string | null;
  settings: { name: string; value: boolean }[];
}

/** An evidence record as `GET /api/tasks/:ref/evidence` lists it. */
export interface EvidenceView {
  id: string;
  status: string;
}

/** A task the runner creates (a `split`'s subtasks, a deferred finding). */
export interface NewTaskInput {
  title: string;
  description?: string;
  /** Refs of tasks it waits for (a split's later parts on earlier ones). */
  depends_on?: string[];
}

/** `POST /api/tasks`'s answer, compact. */
export interface CreatedTasksView {
  created: { ref: string; title: string; status_category: string }[];
}

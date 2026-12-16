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
  lease_owner?: string | null;
  comments?: { author: string; kind: string; body: string; created_at: string }[];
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

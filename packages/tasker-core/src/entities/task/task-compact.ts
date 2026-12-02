import type { TaskCompact, TaskSummaryBase } from "./task.dto.js";

/** The compact form of a task, from its summary and its row's version. */
export const toTaskCompact = (s: TaskSummaryBase, version: number): TaskCompact => ({
  ref: s.ref,
  id: s.id,
  title: s.title,
  status: s.status,
  status_category: s.status_category,
  assignees: s.assignees,
  parent_ref: s.parent_ref,
  updated_at: s.updated_at,
  version,
});

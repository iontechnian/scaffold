import type { TaskCompact, TaskSummaryBase } from "./task.dto.js";
import type { TaskResponseDetail } from "./task.shapes.js";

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

/** What a write returns for `detail`: the full form by default (HTTP, tests, other services), compact when asked (the MCP tools' default). */
export type Shaped<D extends TaskResponseDetail, Full, Compact = TaskCompact> = D extends "compact" ? Compact : Full;

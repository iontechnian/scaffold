import type { TaskCompact, TaskSummaryBase } from "./task.dto.js";
import type { TaskResponseDetail } from "./task.shapes.js";

/** The compact form of a task, from its summary, its row's version and its active lease (`activeLease`). */
export const toTaskCompact = (s: TaskSummaryBase, version: number, lease: TaskCompact["lease"]): TaskCompact => ({
  ref: s.ref,
  id: s.id,
  title: s.title,
  status: s.status,
  status_category: s.status_category,
  assignees: s.assignees,
  parent_ref: s.parent_ref,
  updated_at: s.updated_at,
  version,
  lease,
});

/** What a write returns for `detail`: the full form by default (HTTP, tests, other services), compact when asked (the MCP tools' default). */
export type Shaped<D extends TaskResponseDetail, Full, Compact = TaskCompact> = D extends "compact" ? Compact : Full;

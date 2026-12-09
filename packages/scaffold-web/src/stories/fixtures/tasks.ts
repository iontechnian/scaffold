// Story fixtures: task summaries spread over the statuses of the space in spaces.ts.
import type { TaskSummary } from "../../api";
import { statuses } from "./spaces";

/** A task summary; `ref` defaults to WEB-<n> from a counter, so give it explicitly when another fixture points at it. */
let seq = 100;

export function task(patch: Partial<TaskSummary> & Pick<TaskSummary, "title">): TaskSummary {
  const n = patch.ref ? Number(patch.ref.split("-")[1]) : ++seq;
  const st = statuses.find((s) => s.name === patch.status) ?? statuses[1]!;
  return {
    ref: `WEB-${n}`,
    id: `tsk_${n}`,
    space: "WEB",
    list: "Frontend",
    list_id: "lst_frontend",
    status: st.name,
    status_category: st.category,
    priority: null,
    assignees: [],
    tags: [],
    due_at: null,
    parent_ref: null,
    subtasks_open: 0,
    subtasks_total: 0,
    blocked: false,
    lease_owner: null,
    position: n * 1024,
    updated_at: "2026-12-07T12:00:00.000Z",
    ...patch,
  };
}

export const tasks: TaskSummary[] = [
  task({ ref: "WEB-1", title: "Sketch the pricing page", status: "Backlog", priority: "low", tags: ["design"] }),
  task({ ref: "WEB-2", title: "Sign-in with magic link", status: "To Do", priority: "high", assignees: ["sam"], due_at: "2026-12-10T00:00:00.000Z", fields: { Effort: 3, Area: "API" } }),
  task({ ref: "WEB-3", title: "Fix the flaky upload test", status: "To Do", priority: "urgent", blocked: true, tags: ["tests"] }),
  task({ ref: "WEB-4", title: "Board drag and drop", status: "In Progress", priority: "normal", assignees: ["claude-code"], lease_owner: "claude-code", checklist: { done: 2, total: 5 }, subtasks_open: 1, subtasks_total: 1, pr_summary: { count: 1, state: "draft", checks: "pending" } }),
  task({ ref: "WEB-5", title: "Keyboard shortcut for search", status: "In Progress", parent_ref: "WEB-4", assignees: ["claude-code"] }),
  task({ ref: "WEB-6", title: "Dark mode colours", status: "In Review", priority: "normal", assignees: ["reviewer"], evidence_count: 2, fields: { Area: "UI" }, pr_summary: { count: 2, state: "open", checks: "failing" } }),
  task({ ref: "WEB-7", title: "Footer links", status: "Done", priority: "low", assignees: ["sam"], pr_summary: { count: 1, state: "merged", checks: "passing" } }),
  task({ ref: "WEB-8", title: "Old carousel", status: "Cancelled", pr_summary: { count: 1, state: "closed", checks: null } }),
];

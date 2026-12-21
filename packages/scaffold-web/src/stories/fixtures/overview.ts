// Story fixtures: get_overview as the web app holds it, built from the other fixtures.
import type { Overview } from "../../api";
import { actors } from "./actors";
import { space } from "./spaces";
import { tasks } from "./tasks";

export function overview(patch: Partial<Overview> = {}): Overview {
  return {
    you: { id: "sam", kind: "human", display_name: "Sam", role: "admin", via: undefined, works_for: undefined },
    database: "postgres://scaffold:***@localhost:5432/scaffold",
    spaces: [{ ...space(), task_counts: { backlog: 1, todo: 2, in_progress: 2, review: 1, done: 1, cancelled: 1 } }],
    actors,
    your_open_tasks: tasks.filter((t) => t.assignees.includes("sam") && t.status_category !== "done" && t.status_category !== "cancelled"),
    ready_tasks_available: 3,
    status_categories: ["backlog", "todo", "in_progress", "review", "done", "cancelled"],
    ...patch,
  };
}

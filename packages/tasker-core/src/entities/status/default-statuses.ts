import type { StatusCategory } from "./status-category.js";

export const DEFAULT_STATUSES: { name: string; category: StatusCategory; color: string }[] = [
  { name: "Backlog", category: "backlog", color: "#9ca3af" },
  { name: "To Do", category: "todo", color: "#64748b" },
  { name: "In Progress", category: "in_progress", color: "#3b82f6" },
  { name: "In Review", category: "review", color: "#a855f7" },
  { name: "Done", category: "done", color: "#22c55e" },
  { name: "Cancelled", category: "cancelled", color: "#ef4444" },
];

/**
 * Every custom status belongs to one fixed category. Agents can rely on categories
 * ("done", "in_progress") even when a space uses its own status names.
 */
export const STATUS_CATEGORIES = ["backlog", "todo", "in_progress", "review", "done", "cancelled"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];
export const CLOSED_CATEGORIES: readonly StatusCategory[] = ["done", "cancelled"];

import { z } from "zod";
import { isoDate, taskRef } from "@scaffold/platform-core";
import { COMMENT_KINDS } from "../comment/comment-kind.js";
import { fieldFilterInput, fieldValuesInput } from "../custom-field/field-values.shapes.js";
import { PRIORITIES, type Priority } from "./priority.js";

const priority = z.enum(PRIORITIES);

export interface NewTaskInput {
  title: string;
  description?: string;
  status?: string;
  priority?: Priority;
  assignees?: string[];
  tags?: string[];
  checklist?: string[];
  due_at?: string;
  start_at?: string;
  estimate_minutes?: number;
  metadata?: Record<string, unknown>;
  depends_on?: string[];
  subtasks?: NewTaskInput[];
  fields?: Record<string, string | number | null>;
}

export const newTaskInput: z.ZodType<NewTaskInput> = z.lazy(() =>
  z.object({
    title: z.string().min(1).max(300),
    description: z.string().optional().describe("Markdown. Include context, acceptance criteria and links."),
    status: z.string().optional().describe('Status name or category (e.g. "To Do", "in_progress"). Defaults to the first "todo" status, or to the first "backlog" status when the space\'s process setting new_tasks_start_in_backlog is on (get_overview shows it under "process").'),
    priority: priority.optional(),
    assignees: z.array(z.string()).optional().describe('Actor ids. "me" means the caller.'),
    tags: z.array(z.string()).optional(),
    checklist: z.array(z.string().min(1).max(500)).max(100).optional().describe('Checklist items (steps to tick off while working), e.g. ["tests pass", "docs updated"].'),
    due_at: isoDate.optional(),
    start_at: isoDate.optional(),
    estimate_minutes: z.number().int().positive().optional(),
    metadata: z.record(z.string(), z.unknown()).optional().describe("Free-form JSON for agent bookkeeping (branch, PR url, files, ...)."),
    depends_on: z.array(taskRef).optional().describe("Existing tasks that must be done before this one can start."),
    subtasks: z.array(newTaskInput).optional().describe("Nested subtasks, created under this task in the same list."),
    fields: fieldValuesInput.optional(),
  }),
);

export const createTasksShape = {
  space: z.string().optional().describe("Space key/name/id. Optional if `list` or `parent` identifies it, or only one space exists."),
  list: z.string().optional().describe("List id or name within the space. Defaults to the space's first list."),
  parent: taskRef.optional().describe("Create all tasks as subtasks of this task."),
  tasks: z.array(newTaskInput).min(1).max(100).describe("One or more tasks (with optional nested subtasks) to create."),
};

export const querySortValues = ["priority", "due", "updated", "created", "position"] as const;

export const queryTasksShape = {
  space: z.string().optional().describe("Space key/name/id."),
  list: z.string().optional().describe("List id or name (needs `space` when given by name)."),
  folder: z.string().optional().describe('Only tasks whose list sits in this folder: id, name (with `space`) or "KEY/Folder name".'),
  status: z.array(z.string()).optional().describe("Status names and/or categories to include (e.g. [\"todo\", \"In Review\"])."),
  assignee: z.string().optional().describe('Actor id, "me", or "none" for unassigned.'),
  tags: z.array(z.string()).optional().describe("Tasks must have all of these tags."),
  priority: z.array(priority).optional(),
  parent: z.string().optional().describe('Only subtasks of this task ref, or "none" for top-level tasks only.'),
  text: z.string().optional().describe("Case-insensitive search over title and description. A task ref like \"WEB-12\" also matches that task itself."),
  view: z.string().optional().describe('Saved view (name, "KEY/name" or view id) whose filters to start from; any other argument you pass overrides that filter.'),
  ready_only: z.boolean().optional().describe("Only open, unblocked tasks with no open subtasks: work that can start now."),
  include_closed: z.boolean().optional().describe("Include done/cancelled tasks (excluded by default)."),
  include_archived: z.boolean().optional(),
  due_before: isoDate.optional(),
  updated_since: isoDate.optional(),
  sort: z.enum(querySortValues).optional().describe("Default: priority (urgent first), then due date."),
  fields: fieldFilterInput.optional(),
  limit: z.number().int().min(1).max(200).optional().describe("Default 50."),
  offset: z.number().int().min(0).optional(),
};

export const getTaskShape = {
  task: taskRef,
  comment_limit: z.number().int().min(0).max(500).optional().describe("Most recent comments to include (default 50)."),
  activity_limit: z.number().int().min(0).max(500).optional().describe("Most recent activity entries to include (default 20)."),
  comments: z
    .string()
    .regex(/^(none|all|last:\d{1,3})$/, 'Use "none", "all" or "last:N" with N from 0 to 500, e.g. "last:5".')
    .refine((v) => !v.startsWith("last:") || Number(v.slice("last:".length)) <= 500, 'N in "last:N" is at most 500 (like comment_limit); use "all" for every comment.')
    .optional()
    .describe('Which comments to include: "none", "all", or "last:N" for the N most recent (N at most 500). Overrides comment_limit. Default: the last 50. Pass "none" when you only need the task\'s fields.'),
  activity: z.boolean().optional().describe("false leaves out recent_activity (overrides activity_limit). Default true."),
};

export const taskResponseDetails = ["compact", "full"] as const;
export type TaskResponseDetail = (typeof taskResponseDetails)[number];

/**
 * How much of the task a write tool returns. Agent-facing only (spread into the MCP tools'
 * schemas, not into the HTTP bodies), so the compact default applies to agents while HTTP callers,
 * which never pass `detail`, keep getting the full DTO from the services.
 */
export const taskResponseShape = {
  detail: z
    .enum(taskResponseDetails)
    .default("compact")
    .describe('"compact" (default): ref, id, title, status, assignees, parent_ref, updated_at, version and lease (null fields are omitted, so a top-level task has no parent_ref and an unleased one no lease). "full": the whole task (the tool description says what that includes). Ask for "full" only if you need more than these fields right away; get_task reads the task later.'),
};

export const updateTaskShape = {
  task: taskRef,
  title: z.string().min(1).max(300).optional(),
  description: z.string().optional().describe("Replaces the whole description (markdown)."),
  append_description: z.string().optional().describe("Appended to the end of the description, separated by a blank line."),
  status: z.string().optional().describe("Status name or category, e.g. \"done\" or \"In Review\"."),
  priority: z.enum([...PRIORITIES, "none"]).optional(),
  assignees: z.array(z.string()).optional().describe("Replace all assignees."),
  add_assignees: z.array(z.string()).optional(),
  remove_assignees: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional().describe("Replace all tags."),
  add_tags: z.array(z.string()).optional(),
  remove_tags: z.array(z.string()).optional(),
  due_at: isoDate.nullable().optional().describe("null clears it."),
  start_at: isoDate.nullable().optional(),
  estimate_minutes: z.number().int().positive().nullable().optional(),
  list: z.string().optional().describe("Move to another list in the same space (id or name)."),
  parent: taskRef.nullable().optional().describe("Make it a subtask of another task, or null to make it top-level."),
  metadata: z.record(z.string(), z.unknown()).optional().describe("Shallow-merged into existing metadata; a key set to null is removed."),
  position: z.number().int().optional().describe("Sort order within its status column."),
  archived: z.boolean().optional(),
  fields: fieldValuesInput.optional(),
  expected_version: z.number().int().optional().describe("Optimistic lock: fail with CONFLICT if the task changed since you read this version."),
  override_evidence: z
    .boolean()
    .optional()
    .describe("Humans only: move the task to a review status although its space requires evidence it doesn't have yet (logged in activity). Agents add evidence with add_evidence instead."),
  comment: z.string().optional().describe("Optional note explaining the change; stored as a comment."),
  comment_kind: z.enum(COMMENT_KINDS).optional(),
};

export type CreateTasksInput = z.infer<z.ZodObject<typeof createTasksShape>>;
export type QueryTasksInput = z.infer<z.ZodObject<typeof queryTasksShape>>;
export type GetTaskInput = z.infer<z.ZodObject<typeof getTaskShape>>;
export type UpdateTaskInput = z.infer<z.ZodObject<typeof updateTaskShape>>;

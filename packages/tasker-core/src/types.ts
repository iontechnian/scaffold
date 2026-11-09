import { z } from "zod";

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

/**
 * Every custom status belongs to one fixed category. Agents can rely on categories
 * ("done", "in_progress") even when a space uses its own status names.
 */
export const STATUS_CATEGORIES = ["backlog", "todo", "in_progress", "review", "done", "cancelled"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];
export const CLOSED_CATEGORIES: readonly StatusCategory[] = ["done", "cancelled"];

export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const priorityToInt = (p: Priority): number => PRIORITIES.indexOf(p) + 1;
export const intToPriority = (n: number | null): Priority | null => (n ? (PRIORITIES[n - 1] ?? null) : null);

export const COMMENT_KINDS = ["comment", "progress", "question", "decision", "result"] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];

export const ACTOR_KINDS = ["human", "agent"] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

export const DEFAULT_STATUSES: { name: string; category: StatusCategory; color: string }[] = [
  { name: "Backlog", category: "backlog", color: "#9ca3af" },
  { name: "To Do", category: "todo", color: "#64748b" },
  { name: "In Progress", category: "in_progress", color: "#3b82f6" },
  { name: "In Review", category: "review", color: "#a855f7" },
  { name: "Done", category: "done", color: "#22c55e" },
  { name: "Cancelled", category: "cancelled", color: "#ef4444" },
];

// ---------------------------------------------------------------------------
// Output DTOs (snake_case everywhere so inputs and outputs read the same)
// ---------------------------------------------------------------------------

export interface Actor {
  id: string;
  kind: ActorKind;
  display_name?: string | null;
}

export interface ActorDTO {
  id: string;
  kind: ActorKind;
  display_name: string | null;
  description: string | null;
  last_seen_at: string | null;
}

export interface StatusDTO {
  id: string;
  name: string;
  category: StatusCategory;
  color: string | null;
  position: number;
  /** What this status means in the space's workflow (null when unset). */
  description: string | null;
}

export interface ListDTO {
  id: string;
  space: string;
  name: string;
  description: string | null;
  open_tasks?: number;
}

export interface SpaceDTO {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** Present (true) only for archived spaces, which listSpaces/get_overview hide by default. */
  archived?: boolean;
  statuses: StatusDTO[];
  lists: ListDTO[];
  /** Custom field definitions (non-archived), so agents know what they can set and filter on. */
  fields: FieldDTO[];
}

// Custom fields (TASKER-14)
export const FIELD_TYPES = ["text", "number", "select", "date"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
/** A stored custom field value as returned in DTOs: numbers as JSON numbers, everything else as text. */
export type FieldValue = string | number;

export interface FieldDTO {
  id: string;
  space: string;
  name: string;
  type: FieldType;
  /** Allowed values (select fields only). */
  options: string[] | null;
  description: string | null;
  position: number;
  archived: boolean;
}

export interface TaskSummary {
  ref: string;
  id: string;
  title: string;
  space: string;
  list: string;
  list_id: string;
  status: string;
  status_category: StatusCategory;
  priority: Priority | null;
  assignees: string[];
  tags: string[];
  due_at: string | null;
  parent_ref: string | null;
  subtasks_open: number;
  subtasks_total: number;
  blocked: boolean;
  lease_owner: string | null;
  position: number;
  updated_at: string;
  /** Checklist progress; present only when the task has checklist items. */
  checklist?: ChecklistProgress;
  /** Custom field values by field name; present only when the task has any. */
  fields?: Record<string, FieldValue>;
}

export interface TaskLink {
  ref: string;
  title: string;
  status: string;
  status_category: StatusCategory;
}

export interface CommentDTO {
  id: string;
  task_ref: string;
  author: string;
  author_kind: ActorKind | null;
  /** The connection that posted this on the author's behalf, when different from the author. */
  via: string | null;
  kind: CommentKind;
  body: string;
  created_at: string;
}

export interface ActivityDTO {
  id: string;
  task_ref: string | null;
  space: string | null;
  actor: string;
  /** The connection that performed this on the actor's behalf, when different from the actor. */
  via: string | null;
  action: string;
  summary: string;
  changes: Record<string, [unknown, unknown]> | null;
  created_at: string;
}

export interface TaskDetail extends Omit<TaskSummary, "checklist"> {
  description: string | null;
  start_at: string | null;
  estimate_minutes: number | null;
  metadata: Record<string, unknown> | null;
  created_by: string;
  created_at: string;
  completed_at: string | null;
  archived: boolean;
  version: number;
  lease: { owner: string; expires_at: string } | null;
  parent: TaskLink | null;
  subtasks: TaskLink[];
  depends_on: TaskLink[];
  blocking: TaskLink[];
  comments: CommentDTO[];
  recent_activity: ActivityDTO[];
  /** Checklist items in order; `index` is the 1-based number edit_checklist accepts. */
  checklist: ChecklistItemDTO[];
  /** The space's customised review conventions; absent when the built-in defaults apply. */
  process?: { review: string; source: "space" | "instance" };
}

// Checklists (TASKER-13)
export interface ChecklistProgress {
  done: number;
  total: number;
}

export interface ChecklistItemDTO {
  id: string;
  index: number;
  text: string;
  checked: boolean;
  checked_by: string | null;
  checked_at: string | null;
}

// ---------------------------------------------------------------------------
// Input schemas. Exported as raw shapes so the MCP server can register them directly
// and the HTTP server can validate with z.object(shape).
// ---------------------------------------------------------------------------

const taskRef = z
  .string()
  .min(1)
  .describe('Task reference like "WEB-12" (preferred) or a raw task id "tsk_...".');
const isoDate = z
  .string()
  .describe('ISO-8601 date or datetime, e.g. "2026-11-20" or "2026-11-20T17:00:00Z".');
const priority = z.enum(PRIORITIES);

export const statusInput = z.object({
  name: z.string().min(1).max(40),
  category: z.enum(STATUS_CATEGORIES),
  color: z.string().optional(),
  description: z.string().max(2000).optional().describe("What this status means in the workflow, for humans and agents."),
});

export const createSpaceShape = {
  name: z.string().min(1).max(80).describe("Human-readable space name, e.g. \"Website\"."),
  key: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9]{1,9}$/)
    .optional()
    .describe('Short uppercase prefix for task refs (e.g. "WEB" -> WEB-1). Derived from the name if omitted.'),
  description: z.string().optional(),
  statuses: z
    .array(statusInput)
    .min(1)
    .optional()
    .describe("Custom workflow, in order. Defaults to Backlog, To Do, In Progress, In Review, Done, Cancelled."),
  lists: z
    .array(z.string().min(1))
    .optional()
    .describe('Lists to create inside the space. Defaults to a single "General" list.'),
};

export const createListShape = {
  space: z.string().describe("Space key (e.g. \"WEB\"), name, or id."),
  name: z.string().min(1).max(80),
  description: z.string().optional(),
};

// Custom field values (TASKER-14), used by create_tasks, update_task and query_tasks.
const fieldScalar = z.union([z.string(), z.number()]);
const fieldValuesInput = z
  .record(z.string(), fieldScalar.nullable())
  .describe(
    'Custom field values by field name, e.g. {"Effort": 3, "Area": "Backend", "Ship date": "2026-12-01"}. null clears a value. get_overview / getSpace list the fields of each space with their type and options.',
  );

interface NewTaskInput {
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
    status: z.string().optional().describe('Status name or category (e.g. "To Do", "in_progress"). Defaults to the first "todo" status.'),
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
  status: z.array(z.string()).optional().describe("Status names and/or categories to include (e.g. [\"todo\", \"In Review\"])."),
  assignee: z.string().optional().describe('Actor id, "me", or "none" for unassigned.'),
  tags: z.array(z.string()).optional().describe("Tasks must have all of these tags."),
  priority: z.array(priority).optional(),
  parent: z.string().optional().describe('Only subtasks of this task ref, or "none" for top-level tasks only.'),
  text: z.string().optional().describe("Case-insensitive search over title and description."),
  view: z.string().optional().describe('Saved view (name, "KEY/name" or view id) whose filters to start from; any other argument you pass overrides that filter.'),
  ready_only: z.boolean().optional().describe("Only open, unblocked tasks with no open subtasks: work that can start now."),
  include_closed: z.boolean().optional().describe("Include done/cancelled tasks (excluded by default)."),
  include_archived: z.boolean().optional(),
  due_before: isoDate.optional(),
  updated_since: isoDate.optional(),
  sort: z.enum(querySortValues).optional().describe("Default: priority (urgent first), then due date."),
  fields: z.record(z.string(), z.union([fieldScalar, z.array(fieldScalar).min(1)])).optional().describe('Custom field filter by field name: a value means equality, an array means any of, e.g. {"Area": ["Backend", "Infra"], "Effort": 3}. Tasks must match every field given.'),
  limit: z.number().int().min(1).max(200).optional().describe("Default 50."),
  offset: z.number().int().min(0).optional(),
};

export const getTaskShape = {
  task: taskRef,
  comment_limit: z.number().int().min(0).max(500).optional().describe("Most recent comments to include (default 50)."),
  activity_limit: z.number().int().min(0).max(500).optional().describe("Most recent activity entries to include (default 20)."),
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
  comment: z.string().optional().describe("Optional note explaining the change; stored as a comment."),
  comment_kind: z.enum(COMMENT_KINDS).optional(),
};

export const claimTaskShape = {
  task: taskRef.optional().describe("Specific task to claim. Omit to claim the best ready task matching the filters."),
  space: z.string().optional(),
  list: z.string().optional(),
  tags: z.array(z.string()).optional(),
  lease_minutes: z.number().int().min(1).max(24 * 60).optional().describe("How long the claim lasts before others may take over (default 60). Claim again to renew."),
  force: z.boolean().optional().describe("Claim even if the task is blocked or leased by someone else."),
};

export const releaseTaskShape = {
  task: taskRef,
  status: z.string().optional().describe("Optionally move it, e.g. \"review\" for a hand-off or \"todo\" to give it back."),
  comment: z.string().optional().describe("Hand-off note for whoever picks it up next."),
  unassign: z.boolean().optional().describe("Also remove yourself from the assignees."),
};

export const addCommentShape = {
  task: taskRef,
  body: z.string().min(1).describe("Markdown."),
  kind: z
    .enum(COMMENT_KINDS)
    .optional()
    .describe("comment (default) | progress (work log) | question (needs a human) | decision | result (final outcome)."),
};

export const setDependencyShape = {
  task: taskRef.describe("The task that is blocked."),
  depends_on: taskRef.describe("The task that must finish first."),
  remove: z.boolean().optional().describe("Remove the dependency instead of adding it."),
};

// ---------------------------------------------------------------------------
// Custom fields (TASKER-14)
// ---------------------------------------------------------------------------

const fieldOptions = z
  .array(z.string().min(1).max(100))
  .max(200)
  .describe("Allowed values for a select field, in display order. Matching is case-insensitive; values are stored with this spelling.");

export const createFieldShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  name: z.string().min(1).max(60).describe('Field name, unique within the space (case-insensitive), e.g. "Effort".'),
  type: z.enum(FIELD_TYPES).describe("text | number | select | date. Can't be changed later."),
  options: fieldOptions.optional().describe("Required for select fields: the allowed values, in display order."),
  description: z.string().max(500).optional().describe("What the field means and how to fill it; agents read this."),
};

export const updateFieldShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  field: z.string().min(1).describe("Field name (case-insensitive) or id (fld_...)."),
  name: z.string().min(1).max(60).optional().describe("Rename the field. Values are kept."),
  options: fieldOptions.optional().describe("Replace a select field's options. Removing an option that tasks still use fails; change only the case to rename it."),
  description: z.string().max(500).nullable().optional().describe("null clears it."),
  position: z.number().int().min(0).optional().describe("Display order among the space's fields."),
  archived: z.boolean().optional().describe("Archive (hide) or restore the field. Stored values are kept."),
};

export const listFieldsShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  include_archived: z.boolean().optional().describe("Also list archived fields."),
};

export type CreateFieldInput = z.infer<z.ZodObject<typeof createFieldShape>>;
export type UpdateFieldInput = z.infer<z.ZodObject<typeof updateFieldShape>>;
export type ListFieldsInput = z.infer<z.ZodObject<typeof listFieldsShape>>;

/**
 * Added to every MCP tool. Lets several agent personas (planner, reviewer, ...) share one MCP
 * connection while each action is attributed to the right one.
 */
export const actingAsShape = {
  actor: z
    .string()
    .optional()
    .describe(
      "Act as this registered agent persona (e.g. `reviewer`), so the action is attributed to it. Omit to act as this connection's default identity. Register personas with register_agent.",
    ),
};

export const registerAgentShape = {
  id: z.string().min(1).max(64).describe('Short handle, e.g. "reviewer" or "planner". Lowercase letters, digits, . _ - @.'),
  display_name: z.string().min(1).max(60).describe('Name shown to humans, e.g. "Reviewer".'),
  description: z.string().max(500).optional().describe("What this agent does; shown in get_overview so other agents know who to involve."),
};

export const getActivityShape = {
  task: taskRef.optional(),
  space: z.string().optional(),
  actor: z.string().optional(),
  since: z.string().optional().describe("Activity id cursor (from a previous `cursor`) or ISO timestamp; returns only newer entries."),
  limit: z.number().int().min(1).max(500).optional().describe("Default 50."),
};

// ---------------------------------------------------------------------------
// Saved views (TASKER-6)
// ---------------------------------------------------------------------------

/** The query_tasks filters a saved view can store. Picked from queryTasksShape so they never drift. */
export const viewFilters = z
  .object(queryTasksShape)
  .pick({ space: true, list: true, assignee: true, tags: true, priority: true, status: true, text: true, ready_only: true, include_closed: true })
  .strict()
  .describe('Stored as given (names, not ids). "me" as assignee means whoever runs the view.');

const viewRef = z.string().min(1).describe('Saved view id ("view_..."), name, or "KEY/name" for a view in a space.');

export const listViewsShape = {
  space: z.string().optional().describe("Space key/name/id: return that space's views plus the instance-wide ones. Omit for every view."),
};

export const createViewShape = {
  name: z.string().min(1).max(80).describe('Name shown in the sidebar, e.g. "Needs review". Unique per space (or instance-wide), ignoring case.'),
  space: z.string().optional().describe("Space key/name/id the view belongs to. Omit for an instance-wide view."),
  filters: viewFilters,
};

export const updateViewShape = {
  view: viewRef,
  name: z.string().min(1).max(80).optional(),
  filters: viewFilters.optional().describe("Replaces all stored filters."),
  position: z.number().int().optional().describe("Sort order in the sidebar."),
};

export const deleteViewShape = {
  view: viewRef,
};

export const queryViewShape = {
  view: viewRef,
  limit: queryTasksShape.limit,
  offset: queryTasksShape.offset,
};

export interface ViewDTO {
  id: string;
  name: string;
  /** Space key, or null for an instance-wide view. */
  space: string | null;
  filters: ViewFilters;
  position: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type ViewFilters = z.infer<typeof viewFilters>;
export type ListViewsInput = z.infer<z.ZodObject<typeof listViewsShape>>;
export type CreateViewInput = z.infer<z.ZodObject<typeof createViewShape>>;
export type UpdateViewInput = z.infer<z.ZodObject<typeof updateViewShape>>;
export type DeleteViewInput = z.infer<z.ZodObject<typeof deleteViewShape>>;
export type QueryViewInput = z.infer<z.ZodObject<typeof queryViewShape>>;

// Checklists (TASKER-13)
const checklistItemRef = z
  .union([z.number().int().min(1), z.string().min(1)])
  .describe('A checklist item: its 1-based index as shown in get_task (e.g. 2), its exact text, or its id "chk_...".');

export const editChecklistShape = {
  task: taskRef,
  add: z.array(z.string().min(1).max(500)).max(100).optional().describe("New items, appended to the end in this order."),
  check: z.array(checklistItemRef).optional().describe("Items to tick."),
  uncheck: z.array(checklistItemRef).optional().describe("Items to untick."),
  remove: z.array(checklistItemRef).optional().describe("Items to delete."),
  rename: z
    .array(z.object({ item: checklistItemRef, text: z.string().min(1).max(500).describe("The new text.") }))
    .optional()
    .describe("Change the text of existing items."),
  move: z
    .array(z.object({ item: checklistItemRef, position: z.number().int().min(1).describe("1-based target position.") }))
    .optional()
    .describe("Reorder items."),
};

// ---------------------------------------------------------------------------
// Space settings (TASKER-5): editing a space and its workflow statuses.
// Exposed over HTTP for the web UI only; not MCP tools until there are roles (TASKER-11).
// ---------------------------------------------------------------------------

const spaceRef = z.string().min(1).describe('Space key (e.g. "WEB"), name, or id.');
const statusRef = z.string().min(1).describe('Status name (case-insensitive) or id ("sts_..."). Categories are not accepted here.');
const statusColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .nullable()
  .optional()
  .describe('Hex colour like "#3b82f6"; null falls back to the category colour.');
const describedText = z
  .string()
  .max(2000)
  .nullable()
  .optional()
  .describe("Plain-language explanation for humans and agents of what this is for and when to use it. Empty or null clears it.");

export const updateSpaceShape = {
  space: spaceRef,
  name: z.string().min(1).max(80).optional().describe("New display name. The key never changes, because task refs depend on it."),
  description: describedText,
  archived: z.boolean().optional().describe("true hides the space from listings and get_overview; false restores it."),
};

export const createStatusShape = {
  space: spaceRef,
  name: z.string().min(1).max(40).describe("Unique (case-insensitive) within the space."),
  category: z.enum(STATUS_CATEGORIES).describe("The fixed category agents use to reason about this status."),
  color: statusColor,
  description: describedText,
  position: z.number().int().min(0).optional().describe("0-based place in the workflow. Defaults to the end."),
};

export const updateStatusShape = {
  space: spaceRef,
  status: statusRef,
  name: z.string().min(1).max(40).optional().describe("New name, unique (case-insensitive) within the space."),
  category: z.enum(STATUS_CATEGORIES).optional().describe("New category. Tasks in this status follow it (done/cancelled set completed_at)."),
  color: statusColor,
  description: describedText,
  position: z.number().int().min(0).optional().describe("0-based place in the workflow."),
};

export const reorderStatusesShape = {
  space: spaceRef,
  order: z.array(statusRef).min(1).describe("Every status of the space exactly once, in the new order (names or ids)."),
};

export const deleteStatusShape = {
  space: spaceRef,
  status: statusRef,
  move_to: statusRef.optional().describe("Required when tasks use the status: the status (name or id) to move them to."),
};

export type UpdateSpaceInput = z.infer<z.ZodObject<typeof updateSpaceShape>>;
export type CreateStatusInput = z.infer<z.ZodObject<typeof createStatusShape>>;
export type UpdateStatusInput = z.infer<z.ZodObject<typeof updateStatusShape>>;
export type ReorderStatusesInput = z.infer<z.ZodObject<typeof reorderStatusesShape>>;
export type DeleteStatusInput = z.infer<z.ZodObject<typeof deleteStatusShape>>;

export type CreateSpaceInput = z.infer<z.ZodObject<typeof createSpaceShape>>;
export type CreateListInput = z.infer<z.ZodObject<typeof createListShape>>;
export type CreateTasksInput = z.infer<z.ZodObject<typeof createTasksShape>>;
export type QueryTasksInput = z.infer<z.ZodObject<typeof queryTasksShape>>;
export type GetTaskInput = z.infer<z.ZodObject<typeof getTaskShape>>;
export type UpdateTaskInput = z.infer<z.ZodObject<typeof updateTaskShape>>;
export type ClaimTaskInput = z.infer<z.ZodObject<typeof claimTaskShape>>;
export type ReleaseTaskInput = z.infer<z.ZodObject<typeof releaseTaskShape>>;
export type AddCommentInput = z.infer<z.ZodObject<typeof addCommentShape>>;
export type SetDependencyInput = z.infer<z.ZodObject<typeof setDependencyShape>>;
export type EditChecklistInput = z.infer<z.ZodObject<typeof editChecklistShape>>;
export interface AccessTokenDTO {
  id: string;
  actor: string;
  actor_kind: ActorKind;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface CreateTokenInput {
  /** Actor the token authenticates as; created if missing. */
  actor: string;
  kind?: ActorKind;
  display_name?: string;
  /** Free-form note, e.g. "laptop" or "ci". */
  label?: string;
}

export interface PlaybookDTO {
  name: string;
  title: string;
  /** Space key the resolved text belongs to, or null for instance-wide/built-in. */
  space: string | null;
  /** Where the text came from: a space override, the instance override, or the built-in default. */
  source: "space" | "instance" | "builtin";
  body: string;
  updated_by: string | null;
  updated_at: string | null;
}

export type RegisterAgentInput = z.infer<z.ZodObject<typeof registerAgentShape>>;
export type GetActivityInput = z.infer<z.ZodObject<typeof getActivityShape>>;
export type { NewTaskInput };

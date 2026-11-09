/**
 * Database table definitions. Kept dialect-neutral (text/integer only, timestamps as
 * ISO-8601 strings, JSON as text) so the same queries run on SQLite and Postgres.
 */

export interface SpacesTable {
  id: string;
  key: string;
  name: string;
  description: string | null;
  next_task_number: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface StatusesTable {
  id: string;
  space_id: string;
  name: string;
  category: string;
  color: string | null;
  position: number;
  /** What the status means in this space's workflow; read by agents. */
  description: string | null;
}

export interface ListsTable {
  id: string;
  space_id: string;
  name: string;
  description: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface TasksTable {
  id: string;
  space_id: string;
  list_id: string;
  parent_id: string | null;
  number: number;
  title: string;
  description: string | null;
  status_id: string;
  priority: number | null;
  due_at: string | null;
  start_at: string | null;
  estimate_minutes: number | null;
  position: number;
  metadata: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  archived_at: string | null;
  version: number;
}

export interface ActorsTable {
  id: string;
  kind: string;
  display_name: string | null;
  description: string | null;
  created_at: string;
  last_seen_at: string | null;
}

export interface TaskAssigneesTable {
  task_id: string;
  actor_id: string;
  assigned_at: string;
}

export interface TaskTagsTable {
  task_id: string;
  tag: string;
}

export interface TaskDependenciesTable {
  task_id: string;
  depends_on_id: string;
  created_at: string;
}

export interface CommentsTable {
  id: string;
  task_id: string;
  author_id: string;
  kind: string;
  body: string;
  via: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActivityTable {
  id: string;
  task_id: string | null;
  space_id: string | null;
  actor_id: string;
  via: string | null;
  action: string;
  summary: string;
  changes: string | null;
  created_at: string;
}

export interface ApiTokensTable {
  id: string;
  actor_id: string;
  label: string | null;
  /** sha256 of the secret; the secret itself is shown once and never stored. */
  token_hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface PlaybooksTable {
  id: string;
  name: string;
  /** "*" for instance-wide, otherwise a space id. */
  scope: string;
  body: string;
  updated_by: string;
  updated_at: string;
}

export interface SavedViewsTable {
  id: string;
  name: string;
  /** "*" for instance-wide, otherwise a space id. */
  scope: string;
  /** JSON object: a subset of the query_tasks filters, stored as given. */
  filters: string;
  position: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

// Checklists (TASKER-13)
export interface ChecklistItemsTable {
  id: string;
  task_id: string;
  text: string;
  position: number;
  /** 0 or 1. */
  checked: number;
  checked_by: string | null;
  checked_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface CustomFieldsTable {
  id: string;
  space_id: string;
  name: string;
  /** text | number | select | date */
  type: string;
  /** JSON array of allowed values (select fields only). */
  options: string | null;
  description: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface TaskFieldValuesTable {
  task_id: string;
  field_id: string;
  /** Normalised text: canonical number, YYYY-MM-DD or ISO datetime, select option, or text. */
  value: string;
}

export interface DB {
  spaces: SpacesTable;
  statuses: StatusesTable;
  lists: ListsTable;
  tasks: TasksTable;
  actors: ActorsTable;
  task_assignees: TaskAssigneesTable;
  task_tags: TaskTagsTable;
  task_dependencies: TaskDependenciesTable;
  comments: CommentsTable;
  activity: ActivityTable;
  api_tokens: ApiTokensTable;
  playbooks: PlaybooksTable;
  saved_views: SavedViewsTable;
  checklist_items: ChecklistItemsTable;
  custom_fields: CustomFieldsTable;
  task_field_values: TaskFieldValuesTable;
}

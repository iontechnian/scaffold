/**
 * The database type: every table, one line each. Table interfaces live with their entity
 * (`entities/<entity>/*.table.ts`). Kept dialect-neutral (text/integer only, timestamps as
 * ISO-8601 strings, JSON as text) so the same queries run on SQLite and Postgres.
 */
import type { ActivityTable } from "../entities/activity/activity.table.js";
import type { ActorsTable } from "../entities/actor/actor.table.js";
import type { ChecklistItemsTable } from "../entities/checklist/checklist.table.js";
import type { CommentsTable } from "../entities/comment/comment.table.js";
import type { CustomFieldsTable } from "../entities/custom-field/custom-field.table.js";
import type { TaskFieldValuesTable } from "../entities/custom-field/field-value.table.js";
import type { TaskDependenciesTable } from "../entities/dependency/dependency.table.js";
import type { ListsTable } from "../entities/list/list.table.js";
import type { PlaybooksTable } from "../entities/playbook/playbook.table.js";
import type { SpacesTable } from "../entities/space/space.table.js";
import type { StatusesTable } from "../entities/status/status.table.js";
import type { TaskAssigneesTable } from "../entities/task/task-assignee.table.js";
import type { TaskTagsTable } from "../entities/task/task-tag.table.js";
import type { TasksTable } from "../entities/task/task.table.js";
import type { ApiTokensTable } from "../entities/token/token.table.js";
import type { SavedViewsTable } from "../entities/view/view.table.js";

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

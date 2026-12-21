/**
 * The database type: every Tasker table, one line each, on top of the platform's (actors,
 * api_tokens, activity: `PlatformDB` in platform-core). Table interfaces live with their entity
 * (`entities/<entity>/*.table.ts`). Columns are text/integer (timestamps as ISO-8601
 * strings, JSON as text) from when SQLite was supported; each may move to a native Postgres type
 * in its own migration (decisions.md D86).
 */
import type { PlatformDB } from "@scaffold/platform-core";
import type { ChecklistItemsTable } from "../entities/checklist/checklist.table.js";
import type { CommentsTable } from "../entities/comment/comment.table.js";
import type { CustomPromptsTable } from "../entities/custom-prompt/custom-prompt.table.js";
import type { CustomFieldsTable } from "../entities/custom-field/custom-field.table.js";
import type { TaskFieldValuesTable } from "../entities/custom-field/field-value.table.js";
import type { EvidenceSectionsTable, EvidenceTable } from "../entities/evidence/evidence.table.js";
import type { TaskDependenciesTable } from "../entities/dependency/dependency.table.js";
import type { FoldersTable } from "../entities/folder/folder.table.js";
import type { ListsTable } from "../entities/list/list.table.js";
import type { PlaybooksTable } from "../entities/playbook/playbook.table.js";
import type { ProcessSettingsTable } from "../entities/playbook/process-setting.table.js";
import type { SpacesTable } from "../entities/space/space.table.js";
import type { StatusesTable } from "../entities/status/status.table.js";
import type { TaskAssigneesTable } from "../entities/task/task-assignee.table.js";
import type { TaskTagsTable } from "../entities/task/task-tag.table.js";
import type { TasksTable } from "../entities/task/task.table.js";
import type { SavedViewsTable } from "../entities/view/view.table.js";

export interface DB extends PlatformDB {
  spaces: SpacesTable;
  statuses: StatusesTable;
  lists: ListsTable;
  folders: FoldersTable;
  tasks: TasksTable;
  task_assignees: TaskAssigneesTable;
  task_tags: TaskTagsTable;
  task_dependencies: TaskDependenciesTable;
  comments: CommentsTable;
  playbooks: PlaybooksTable;
  saved_views: SavedViewsTable;
  checklist_items: ChecklistItemsTable;
  custom_fields: CustomFieldsTable;
  task_field_values: TaskFieldValuesTable;
  evidence: EvidenceTable;
  evidence_sections: EvidenceSectionsTable;
  process_settings: ProcessSettingsTable;
  custom_prompts: CustomPromptsTable;
}

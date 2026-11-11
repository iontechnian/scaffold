import type { EditChecklistInput, TaskerService } from "@scaffold/tasker-core";

/** DTO types the UI uses, re-exported from tasker-core so components import them from one place. */
export type {
  ActivityDTO,
  ChecklistItemDTO,
  CommentDTO,
  CommentKind,
  FieldDTO,
  FieldType,
  FieldValue,
  ListDTO,
  Priority,
  QueryTasksInput,
  SpaceDTO,
  StatusCategory,
  StatusDTO,
  TaskDetail,
  TaskLink,
  TaskSummary,
  ViewDTO,
  ViewFilters,
} from "@scaffold/tasker-core";

export type Overview = Awaited<ReturnType<TaskerService["getOverview"]>>;
export type EditChecklistOps = Omit<EditChecklistInput, "task">;

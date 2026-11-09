import type { Db } from "../../shared/db.js";
import type { SpacesTable } from "../space/space.table.js";
import type { TaskRow } from "./task-row.js";
import type { TaskDetail, TaskSummary } from "./task.dto.js";
import type { TaskQueryBuilder } from "./task.repository.js";
import type { NewTaskInput, QueryTasksInput, UpdateTaskInput } from "./task.shapes.js";

/**
 * Extension points that let other entities (checklists, custom fields, saved views, playbooks) take
 * part in task reads and writes without editing the task services. Implementations live in their
 * own entity folder and are registered in container.ts, one line each.
 */

/** Adds fields to task summaries, e.g. checklist progress. Return entries only for tasks that have something. */
export interface TaskSummaryEnricher {
  summaries(db: Db, taskIds: string[]): Promise<Map<string, Partial<TaskSummary>>>;
}

/** Adds fields to get_task's details, e.g. the checklist items. */
export interface TaskDetailEnricher {
  detail(db: Db, row: TaskRow): Promise<Partial<TaskDetail>>;
}

/** Runs inside create_tasks' transaction for each new task. */
export interface TaskCreateHook {
  onCreate(db: Db, ctx: { space: SpacesTable; taskId: string; node: NewTaskInput; ts: string }): Promise<void>;
}

/** Runs inside update_task's transaction; returns activity `changes` for what it changed. */
export interface TaskUpdateHook {
  onUpdate(db: Db, ctx: { space: SpacesTable; row: TaskRow; input: UpdateTaskInput }): Promise<Record<string, [unknown, unknown]>>;
}

/** Takes part in query_tasks: rewrite the input first (`prepare`), or narrow the query (`filter`). */
export interface TaskQueryExtension {
  prepare?(input: QueryTasksInput): Promise<QueryTasksInput>;
  filter?(db: Db, q: TaskQueryBuilder, input: QueryTasksInput, space: SpacesTable | null): Promise<TaskQueryBuilder>;
}

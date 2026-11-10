import type { CreateTasksInput, QueryTasksInput, TaskDetail, TaskSummary, UpdateTaskInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

export const taskApi = {
  queryTasks: (q: QueryTasksInput) => req<{ tasks: TaskSummary[]; total: number; has_more: boolean }>("POST", "/api/tasks/query", q),
  task: (ref: string) => req<TaskDetail>("GET", `/api/tasks/${enc(ref)}`),
  createTasks: (input: CreateTasksInput) => req<{ created: TaskSummary[] }>("POST", "/api/tasks", input),
  updateTask: (ref: string, patch: Omit<UpdateTaskInput, "task">) => req<TaskDetail>("PATCH", `/api/tasks/${enc(ref)}`, patch),
};

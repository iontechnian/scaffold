import type { TasksTable } from "./task.table.js";

/** A task row joined with what every DTO needs (see TaskRepository.query). */
export type TaskRow = TasksTable & {
  space_key: string;
  list_name: string;
  status_name: string;
  status_category: string;
  parent_number: number | null;
};

export const refOf = (row: { space_key: string; number: number }) => `${row.space_key}-${row.number}`;

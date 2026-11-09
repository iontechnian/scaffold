import type { TasksTable } from "./task.table.js";

/** The task's lease if it hasn't expired at `at`, else null. */
export function activeLease(row: Pick<TasksTable, "lease_owner" | "lease_expires_at">, at: string) {
  if (!row.lease_owner || !row.lease_expires_at || row.lease_expires_at <= at) return null;
  return { owner: row.lease_owner, expires_at: row.lease_expires_at };
}

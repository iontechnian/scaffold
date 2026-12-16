import type { RunDTO } from "@scaffold/runner-core";
import { enc, req } from "./client";

/** A task's runs (RUN-4, docs/suite/runner.md §7), by attempt: the task drawer's Runs section. */
export const runApi = {
  taskRuns: (task: string) => req<RunDTO[]>("GET", `/api/runs?task=${enc(task)}`),
};

/** What the drawer's Runs section calls, so stories can pass a stub (`components/runners/TaskRuns`). */
export type RunClient = typeof runApi;

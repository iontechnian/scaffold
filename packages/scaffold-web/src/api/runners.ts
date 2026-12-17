import type { RunDTO, RunnerDTO, RunQuestionDTO, UsageSummaryDTO } from "@scaffold/runner-core";
import { enc, req } from "./client";

/**
 * Runners (RUN-3, RUN-4, RUN-7, docs/suite/runner.md §7): anyone signed in reads them, a runner's
 * open runs (what it is working on, and the PRs waiting for the person) and its open questions;
 * admins assign and unassign its spaces. Releasing a task is moving it to To Do (D73), so there is
 * no release call.
 */
export const runnerApi = {
  runners: () => req<RunnerDTO[]>("GET", "/api/runners"),
  runnerOpenRuns: (runner: string) => req<RunDTO[]>("GET", `/api/runners/${enc(runner)}/runs`),
  /** Every runner's usage over 5 hours and 7 days, its budgets and its open runs' spend, and the total (RUN-12). */
  runnerUsage: () => req<UsageSummaryDTO>("GET", "/api/runner-usage"),
  runnerQuestions: (runner: string) => req<RunQuestionDTO[]>("GET", `/api/runners/${enc(runner)}/questions`),
  assignRunnerSpace: (runner: string, space: string) => req<RunnerDTO>("PUT", `/api/runners/${enc(runner)}/spaces/${enc(space)}`),
  unassignRunnerSpace: (runner: string, space: string) => req<RunnerDTO>("DELETE", `/api/runners/${enc(runner)}/spaces/${enc(space)}`),
};

/** What the Runners screen calls, so its stories can pass a stub (`components/runners/RunnersPage`). */
export type RunnerClient = typeof runnerApi;

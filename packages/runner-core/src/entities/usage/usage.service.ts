import type { Clock } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { NO_USAGE, sumUsage, usageDTO, type UsageColumns } from "../run/run-usage.js";
import type { RunRepository } from "../run/run.repository.js";
import { microsToUsd } from "../runner/runner-budget.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import { USAGE_WINDOWS, type OpenRunUsageDTO, type UsageSummaryDTO, type UsageWindowKey } from "./usage.dto.js";
import type { UsageRepository } from "./usage.repository.js";
import type { UsageRow } from "./usage-row.js";
import { addUsage, usageSince } from "./usage-window.js";

/**
 * Usage against budgets (RUN-12, runner.md §7, decisions.md D85), for the Runners screen: each
 * runner's spend over the last 5 hours and 7 days (`usageSince`) next to the budgets it reported, its
 * open runs' and their tasks' spend, and the total over every run. Read-only, for anyone signed in.
 * A run's and a task's spend are counted as the runner counts them when it checks its budgets: a
 * run's is its `usage` (`sumUsage`), a task's the sum over its runs.
 */
export class UsageService {
  constructor(
    private readonly db: Db,
    private readonly runners: RunnerRepository,
    private readonly runs: RunRepository,
    private readonly rows: UsageRepository,
    private readonly clock: Clock,
  ) {}

  async summary(): Promise<UsageSummaryDTO> {
    const at = this.clock.now();
    const now = Date.parse(at);
    const windows = USAGE_WINDOWS.map((w) => ({ key: w.key, hours: w.hours, since: new Date(now - w.hours * 3_600_000).toISOString() }));
    const widest = windows.reduce((a, b) => (b.since < a.since ? b : a)).since;
    const recent = await this.rows.since(this.db, widest);
    const perWindow = new Map(windows.map((w) => [w.key, usageSince(recent, w.since)]));
    const runners = await this.runners.all(this.db);
    const open = new Map(await Promise.all(runners.map(async (r) => [r.id, await this.runs.openOfRunner(this.db, r.id)] as const)));
    const openRuns = [...open.values()].flat();
    const taskRuns = await this.rows.runsOfTasks(this.db, [...new Set(openRuns.map((r) => r.task_id))]);
    const runRows = await this.rows.ofRuns(this.db, taskRuns.map((r) => r.id));
    const rowsOf = new Map<string, UsageRow[]>();
    for (const x of runRows) rowsOf.set(x.run_id, [...(rowsOf.get(x.run_id) ?? []), x]);
    const runUsd = new Map(taskRuns.map((r) => [r.id, sumUsage(rowsOf.get(r.id) ?? []).cost_usd]));
    const taskUsd = new Map<string, number>();
    for (const r of taskRuns) taskUsd.set(r.task_id, (taskUsd.get(r.task_id) ?? 0) + (runUsd.get(r.id) ?? 0));
    const byWindow = (pick: (m: Map<string, UsageColumns>) => UsageColumns) => Object.fromEntries(windows.map((w) => [w.key, usageDTO(pick(perWindow.get(w.key)!))])) as Record<UsageWindowKey, ReturnType<typeof usageDTO>>;
    return {
      at,
      windows,
      runners: runners.map((r) => ({
        runner: { id: r.id, name: r.name, link: `runner://${r.name}` },
        run_budget_usd: microsToUsd(r.run_budget_micros),
        task_budget_usd: microsToUsd(r.task_budget_micros),
        usage: byWindow((m) => m.get(r.id) ?? NO_USAGE),
        open_runs: (open.get(r.id) ?? []).map((run): OpenRunUsageDTO => ({ run: run.id, task_id: run.task_id, run_usd: runUsd.get(run.id) ?? 0, task_usd: taskUsd.get(run.task_id) ?? 0 })),
      })),
      total: byWindow((m) => addUsage(m.values())),
    };
  }
}

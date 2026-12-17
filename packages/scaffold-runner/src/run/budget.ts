import type { RunDTO, UsageDTO } from "@scaffold/runner-core";
import { BudgetAgents } from "../agents/budget-agents.js";
import type { RunnerConfig } from "../config/runner-config.js";
import type { ScaffoldApi } from "../scaffold/scaffold-api.js";
import type { RunnerDeps } from "./run-context.js";

/** What a run and its task have spent, against the runner's budgets (RUN-12, decisions.md D85). */
export interface BudgetCheck {
  run: { usage: UsageDTO; budget: number | null };
  /** The task's spend over all its runs, this one included. */
  task: { usage: UsageDTO; runs: number; budget: number | null };
}

/** The SDK's result when an agent stopped at its `maxBudgetUsd`, as a failed stage's summary carries it. */
export const BUDGET_STOP = "error_max_budget_usd";

const ZERO: UsageDTO = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0 };

const add = (a: UsageDTO, b: UsageDTO): UsageDTO => ({
  input_tokens: a.input_tokens + b.input_tokens,
  output_tokens: a.output_tokens + b.output_tokens,
  cache_read_tokens: a.cache_read_tokens + b.cache_read_tokens,
  cache_write_tokens: a.cache_write_tokens + b.cache_write_tokens,
  cost_usd: a.cost_usd + b.cost_usd,
});

/**
 * Reads what the run and its task have spent, from scaffold (the run's `usage`, the sum over the
 * task's runs), or null when the runner has no budget. Read before each step, so a restart or another
 * runner's earlier attempts count too.
 */
export async function readBudget(api: ScaffoldApi, config: RunnerConfig, run: RunDTO): Promise<BudgetCheck | null> {
  if (config.runBudgetUsd === null && config.taskBudgetUsd === null) return null;
  const runs = config.taskBudgetUsd === null ? [run] : await api.taskRuns(run.task.id);
  // This run as just read, in case the list is a moment behind it.
  const task = runs.filter((r) => r.id !== run.id).reduce((sum, r) => add(sum, r.usage), run.usage);
  return { run: { usage: run.usage, budget: config.runBudgetUsd }, task: { usage: task, runs: runs.some((r) => r.id === run.id) ? runs.length : runs.length + 1, budget: config.taskBudgetUsd } };
}

/** What is left before the nearer budget, in USD; null without budgets. */
export function remainingUsd(b: BudgetCheck): number | null {
  const left = [b.run.budget !== null ? b.run.budget - b.run.usage.cost_usd : null, b.task.budget !== null ? b.task.budget - b.task.usage.cost_usd : null].filter((x) => x !== null);
  return left.length ? Math.min(...left) : null;
}

const usd = (n: number) => `$${n.toFixed(2)}`;
const tokens = (u: UsageDTO) => {
  const n = u.input_tokens + u.output_tokens + u.cache_read_tokens + u.cache_write_tokens;
  return n >= 999_950 ? `${(n / 1_000_000).toFixed(1)}M tokens` : n >= 1000 ? `${(n / 1000).toFixed(1)}k tokens` : `${n} tokens`;
};

/**
 * Why the run must stop for its budgets, with the numbers, or null while both have room. A budget
 * counts as reached once the spend is at it, and also when an agent was stopped at its cap (`stopped`:
 * the SDK's estimate may reach the cap a little before scaffold's totals do).
 */
export function budgetReached(b: BudgetCheck, label: string, stopped = false): string | null {
  const runOver = b.run.budget !== null && b.run.usage.cost_usd >= b.run.budget;
  const taskOver = b.task.budget !== null && b.task.usage.cost_usd >= b.task.budget;
  if (!runOver && !taskOver && !stopped) return null;
  const parts = [
    `this run (${label}) has cost ${usd(b.run.usage.cost_usd)} (${tokens(b.run.usage)}) of its ${b.run.budget !== null ? `${usd(b.run.budget)} budget per run` : "unlimited budget per run"}`,
    `the task has cost ${usd(b.task.usage.cost_usd)} (${tokens(b.task.usage)}) over ${b.task.runs} run${b.task.runs === 1 ? "" : "s"} of its ${b.task.budget !== null ? `${usd(b.task.budget)} budget per task` : "unlimited budget per task"}`,
  ];
  const which = runOver && taskOver ? "budgets per run and per task reached" : runOver ? "budget per run reached" : taskOver ? "budget per task reached" : "an agent stopped at what was left of the budget";
  // The task's budget is the one to raise when it is reached, or when an agent's cap came from it.
  const taskBinds = taskOver || (!runOver && b.task.budget !== null && (b.run.budget === null || b.task.budget - b.task.usage.cost_usd <= b.run.budget - b.run.usage.cost_usd));
  const fix = taskBinds
    ? "To carry on, raise task_budget_usd in the runner's sandbox definition (or SCAFFOLD_RUNNER_TASK_BUDGET_USD) and restart the runner, or split the task"
    : "Moving the task back to To Do starts a new run with a fresh budget per run";
  return `${which}: ${parts.join("; ")}. ${fix}.`;
}

/**
 * The budgets for whatever is about to start agents on a run (a pipeline step, a waiting run's work,
 * a decision recorded on it): `over`, the reason to park when one is reached (null while both have
 * room or the runner has none), and `deps` whose agents are capped at what is left. `label` as
 * `RunContext.label`.
 */
export async function budgetFor(deps: RunnerDeps, run: RunDTO, label: string): Promise<{ deps: RunnerDeps; over: string | null }> {
  const budget = await readBudget(deps.api, deps.config, run);
  if (!budget) return { deps, over: null };
  const left = remainingUsd(budget);
  return {
    deps: left === null ? deps : { ...deps, agents: new BudgetAgents(deps.agents, left) },
    over: budgetReached(budget, label, !!run.stages.at(-1)?.summary?.includes(BUDGET_STOP)),
  };
}

/** "budgets $5.00 per run, none per task", for the registration's log line. */
export const budgetLine = (config: Pick<RunnerConfig, "runBudgetUsd" | "taskBudgetUsd">) =>
  `budgets ${config.runBudgetUsd !== null ? usd(config.runBudgetUsd) : "none"} per run, ${config.taskBudgetUsd !== null ? usd(config.taskBudgetUsd) : "none"} per task`;

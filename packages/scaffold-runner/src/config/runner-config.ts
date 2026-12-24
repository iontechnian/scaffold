import { homedir } from "node:os";
import { join } from "node:path";
import { envName, readEnv } from "@scaffold/platform-core";
import type { SandboxSettings } from "@scaffold/runner-core";

/** A review's effort level, as `/code-review` and the Agent SDK take it. */
export type Effort = "low" | "medium" | "high";

/**
 * The runner's settings (decisions.md D76 (6)). Each is a `SCAFFOLD_RUNNER_*` variable read with
 * `readEnv`; the scaffold server's URL and token fall back to the sandbox's MCP connection
 * (`SANDBOX_TASKER_MCP_URL` without its `/mcp`, `SANDBOX_TASKER_TOKEN`), so a sandbox needs no new
 * settings. When `sandbox` names a stored definition, the eight settings it holds (concurrency, the
 * three models, review effort, retry limit, the budgets per run and per task) are taken from its `runner_settings` at each registration,
 * except the ones a variable set (`setByEnv`), which win for local runs (RUN-18,
 * `sandbox-settings.ts`); the values here are then the environment's or D76's defaults.
 */
export interface RunnerConfig {
  /** The runner's name in scaffold (`SCAFFOLD_RUNNER_NAME`, default `sandbox`). */
  name: string;
  /** The sandbox it runs in (`SCAFFOLD_RUNNER_SANDBOX`), or null. */
  sandbox: string | null;
  /** The scaffold server's base URL, e.g. http://host.docker.internal:4317 (`SCAFFOLD_RUNNER_URL`). */
  scaffoldUrl: string;
  /** The runner's scaffold token (`SCAFFOLD_RUNNER_TOKEN`); never logged. */
  scaffoldToken: string;
  /** The main checkout the task scripts run from (`SCAFFOLD_RUNNER_REPO`, default the current directory). */
  repoDir: string;
  /** Where PR bodies and run notes go (`SCAFFOLD_RUNNER_STATE_DIR`, default ~/.local/state/scaffold-runner). */
  stateDir: string;
  /** Seconds between polls when there is nothing to do (`SCAFFOLD_RUNNER_POLL_SECONDS`, default 60). */
  pollSeconds: number;
  /** Build and follow-up agents' model (`SCAFFOLD_RUNNER_BUILD_MODEL`, default `opus`, the latest Opus: D76 (2)). */
  buildModel: string;
  /** Review agents' model (`SCAFFOLD_RUNNER_REVIEW_MODEL`, default `opus`). */
  reviewModel: string;
  /** Decision agents' model (`SCAFFOLD_RUNNER_DECISION_MODEL`, default `sonnet`: D76 (2)). */
  decisionModel: string;
  /** A fixed review effort (`SCAFFOLD_RUNNER_REVIEW_EFFORT`: low, medium or high), or null for D76 (3)'s choice (the default, `auto`). */
  reviewEffort: Effort | null;
  /** Follow-up builds for findings or failing checks per hand-off round before parking (`SCAFFOLD_RUNNER_RETRY_LIMIT`, default 2: D76 (4)). */
  retryLimit: number;
  /** The claim's lease in minutes, renewed at every stage (`SCAFFOLD_RUNNER_LEASE_MINUTES`, default 120). */
  leaseMinutes: number;
  /** How long to wait for CI, in minutes (`SCAFFOLD_RUNNER_CI_MINUTES`, default 60). */
  ciMinutes: number;
  /**
   * How many tasks it works on at once (`SCAFFOLD_RUNNER_CONCURRENCY`, 1 to 3 (D76 (1)), default 1
   * as in a sandbox definition's settings (D83 (3)); RUN-19). A second task starts beside one being
   * built only when the overlapping-tasks decision says `parallel`; waiting PRs don't count, but
   * one being brought up to date or changed takes a place while it is worked on.
   */
  concurrency: number;
  /**
   * The most a run (one attempt at a task) may cost, in USD, before the task is parked
   * (`SCAFFOLD_RUNNER_RUN_BUDGET_USD`; unset: no budget; RUN-12, D85).
   */
  runBudgetUsd: number | null;
  /** The most a task may cost over all its runs, in USD, before it is parked (`SCAFFOLD_RUNNER_TASK_BUDGET_USD`; unset: no budget). */
  taskBudgetUsd: number | null;
  /** Whether the first build agent gets the task's briefing (`SCAFFOLD_RUNNER_BRIEFING`: on, the default, or off; RUN-8). */
  briefing: boolean;
  /** The sandbox definition's settings a `SCAFFOLD_RUNNER_*` variable set, so the definition's value doesn't replace them. */
  setByEnv: ReadonlySet<keyof SandboxSettings>;
}

/** The variable (without `SCAFFOLD_`) behind each setting a sandbox definition holds. */
export const SANDBOX_SETTING_ENV: Record<keyof SandboxSettings, string> = {
  concurrency: "RUNNER_CONCURRENCY",
  build_model: "RUNNER_BUILD_MODEL",
  review_model: "RUNNER_REVIEW_MODEL",
  decision_model: "RUNNER_DECISION_MODEL",
  review_effort: "RUNNER_REVIEW_EFFORT",
  retry_limit: "RUNNER_RETRY_LIMIT",
  run_budget_usd: "RUNNER_RUN_BUDGET_USD",
  task_budget_usd: "RUNNER_TASK_BUDGET_USD",
};

/** The most tasks a runner builds at once (D76 (1)). */
export const MAX_CONCURRENCY = 3;

const int = (name: string, fallback: number, min: number, max: number, env: NodeJS.ProcessEnv): number => {
  const raw = readEnv(name, env);
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${envName(name, env)} is "${raw}"; use a whole number from ${min} to ${max} (default ${fallback}).`);
  return n;
};

/** The largest budget a setting takes, in USD (as a sandbox definition's and registration's): scaffold stores it in micro-dollars in an integer column, which holds up to about $2,147 on Postgres. */
export const MAX_BUDGET_USD = 2_000;

/** A budget in USD, or null: unset, or `none` (which, set, keeps a definition's budget from applying). */
const budget = (name: string, env: NodeJS.ProcessEnv): number | null => {
  const raw = readEnv(name, env)?.trim();
  if (!raw || raw.toLowerCase() === "none") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_BUDGET_USD) throw new Error(`${envName(name, env)} is "${raw}"; use an amount in USD above 0 and up to ${MAX_BUDGET_USD} (e.g. 5 or 12.50), or none for no budget (the default).`);
  return n;
};

/** The base URL of a scaffold MCP URL (`http://h:4317/mcp` → `http://h:4317`). */
export const baseOfMcpUrl = (url: string) => url.trim().replace(/\/+$/, "").replace(/\/mcp$/, "");

/** Reads the runner's settings; throws a message naming the variable to fix. */
export function readRunnerConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): RunnerConfig {
  const url = readEnv("RUNNER_URL", env)?.trim() || (env.SANDBOX_TASKER_MCP_URL ? baseOfMcpUrl(env.SANDBOX_TASKER_MCP_URL) : "");
  if (!url) throw new Error(`Set ${envName("RUNNER_URL", env)} to the scaffold server's URL (e.g. http://host.docker.internal:4317), or SANDBOX_TASKER_MCP_URL in the sandbox.`);
  const token = readEnv("RUNNER_TOKEN", env)?.trim() || env.SANDBOX_TASKER_TOKEN?.trim() || "";
  if (!token) throw new Error(`Set ${envName("RUNNER_TOKEN", env)} to the runner's scaffold token (scaffold token create <agent>, or the web app's Access tokens screen), or SANDBOX_TASKER_TOKEN in the sandbox.`);
  const effort = (readEnv("RUNNER_REVIEW_EFFORT", env)?.trim() || "auto").toLowerCase();
  if (!["auto", "low", "medium", "high"].includes(effort)) throw new Error(`${envName("RUNNER_REVIEW_EFFORT", env)} is "${effort}"; use auto (the default: medium, high for storage, migrations, auth or permissions), low, medium or high.`);
  const briefing = (readEnv("RUNNER_BRIEFING", env)?.trim() || "on").toLowerCase();
  if (!["on", "off"].includes(briefing)) throw new Error(`${envName("RUNNER_BRIEFING", env)} is "${briefing}"; use on (the default) or off.`);
  return {
    name: readEnv("RUNNER_NAME", env)?.trim() || "sandbox",
    sandbox: readEnv("RUNNER_SANDBOX", env)?.trim() || null,
    scaffoldUrl: url.replace(/\/+$/, ""),
    scaffoldToken: token,
    repoDir: readEnv("RUNNER_REPO", env)?.trim() || cwd,
    stateDir: readEnv("RUNNER_STATE_DIR", env)?.trim() || join(homedir(), ".local", "state", "scaffold-runner"),
    pollSeconds: int("RUNNER_POLL_SECONDS", 60, 5, 3600, env),
    buildModel: readEnv("RUNNER_BUILD_MODEL", env)?.trim() || "opus",
    reviewModel: readEnv("RUNNER_REVIEW_MODEL", env)?.trim() || "opus",
    decisionModel: readEnv("RUNNER_DECISION_MODEL", env)?.trim() || "sonnet",
    reviewEffort: effort === "auto" ? null : (effort as Effort),
    retryLimit: int("RUNNER_RETRY_LIMIT", 2, 0, 10, env),
    leaseMinutes: int("RUNNER_LEASE_MINUTES", 120, 10, 1440, env),
    ciMinutes: int("RUNNER_CI_MINUTES", 60, 1, 600, env),
    concurrency: int("RUNNER_CONCURRENCY", 1, 1, MAX_CONCURRENCY, env),
    briefing: briefing === "on",
    runBudgetUsd: budget("RUNNER_RUN_BUDGET_USD", env),
    taskBudgetUsd: budget("RUNNER_TASK_BUDGET_USD", env),
    setByEnv: new Set((Object.keys(SANDBOX_SETTING_ENV) as (keyof SandboxSettings)[]).filter((k) => !!readEnv(SANDBOX_SETTING_ENV[k], env)?.trim())),
  };
}

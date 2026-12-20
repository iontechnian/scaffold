import type { SandboxSettings } from "@scaffold/runner-core";
import { MAX_CONCURRENCY, SANDBOX_SETTING_ENV, type Effort, type RunnerConfig } from "./runner-config.js";

/** What applying a definition's settings did: a line per setting that changed, and a warning per value the runner can't use as given. */
export interface AppliedSettings {
  changed: string[];
  warnings: string[];
}

/**
 * Takes the settings of a stored sandbox definition (its `runner_settings`: the ones set, the rest
 * D76's defaults) into `config`, in place, so the runs read them from the next step on (RUN-18).
 * A setting a `SCAFFOLD_RUNNER_*` variable set (`config.setByEnv`) keeps the variable's value.
 * A definition allows `concurrency` up to 10, but the runner works on at most 3 tasks (D76 (1),
 * D84): a higher value is clamped to 3 with a warning rather than refused, so a definition stored
 * for a later runner doesn't stop this one from starting.
 */
export function applySandboxSettings(config: RunnerConfig, settings: SandboxSettings): AppliedSettings {
  const changed: string[] = [];
  const warnings: string[] = [];
  const take = <K extends keyof RunnerConfig>(setting: keyof SandboxSettings, key: K, value: RunnerConfig[K]) => {
    if (config.setByEnv.has(setting)) {
      if (config[key] !== value) changed.push(`${setting} stays ${show(setting, config[key])} (SCAFFOLD_${SANDBOX_SETTING_ENV[setting]} is set; the definition says ${show(setting, value)})`);
      return;
    }
    if (config[key] === value) return;
    changed.push(`${setting} ${show(setting, config[key])} -> ${show(setting, value)}`);
    config[key] = value;
  };
  let concurrency = settings.concurrency;
  if (concurrency > MAX_CONCURRENCY || concurrency < 1) {
    const clamped = Math.min(MAX_CONCURRENCY, Math.max(1, concurrency));
    if (!config.setByEnv.has("concurrency")) warnings.push(`the definition's concurrency is ${concurrency}, but a runner works on 1 to ${MAX_CONCURRENCY} tasks at once (D76 (1)); using ${clamped}`);
    concurrency = clamped;
  }
  take("concurrency", "concurrency", concurrency);
  take("build_model", "buildModel", settings.build_model);
  take("review_model", "reviewModel", settings.review_model);
  take("decision_model", "decisionModel", settings.decision_model);
  take("review_effort", "reviewEffort", settings.review_effort === "auto" ? null : (settings.review_effort as Effort));
  take("retry_limit", "retryLimit", settings.retry_limit);
  // A definition stored before RUN-12 has no budgets: none.
  take("run_budget_usd", "runBudgetUsd", settings.run_budget_usd ?? null);
  take("task_budget_usd", "taskBudgetUsd", settings.task_budget_usd ?? null);
  return { changed, warnings };
}

/** A value for the log: no review effort is `auto`, no budget `none`, a budget in dollars. */
const show = (setting: keyof SandboxSettings, v: unknown) => (v === null ? (setting === "review_effort" ? "auto" : "none") : setting.endsWith("_usd") ? `$${Number(v).toFixed(2)}` : String(v));

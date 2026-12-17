import { z } from "zod";
import { RUNNER_NAME_RULE } from "./runner-name.js";

const budget = z.number().positive().max(100_000).nullable().optional();

/** `POST /api/runners`: a runner registers, or registers again after a restart or an upgrade. */
export const registerRunnerShape = {
  name: z.string().trim().min(1).max(64).describe(`The runner's name, unique on this server: ${RUNNER_NAME_RULE}. Registering an existing name again (with the same token) updates its version and sandbox.`),
  version: z.string().trim().min(1).max(100).describe("The runner program's version, e.g. 0.1.0."),
  sandbox: z.string().trim().min(1).max(200).nullable().optional().describe("The sandbox the runner runs in (its definition's name). Omitted or null when it has none."),
  sandbox_version: z.number().int().min(1).nullable().optional().describe("The version of that sandbox definition the runner was made from (its `version`). Only with `sandbox`; omitted or null when unknown."),
  run_budget_usd: budget.describe("The budget per run the runner enforces, in USD (RUN-12): it parks a run's task once the run has cost this much. Omitted or null when it has none."),
  task_budget_usd: budget.describe("The budget per task the runner enforces, in USD, over all the task's runs. Omitted or null when it has none."),
};
export type RegisterRunnerInput = z.infer<z.ZodObject<typeof registerRunnerShape>>;

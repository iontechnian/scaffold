import { z } from "zod";
import { RUNNER_NAME_RULE } from "./runner-name.js";

/** `POST /api/runners`: a runner registers, or registers again after a restart or an upgrade. */
export const registerRunnerShape = {
  name: z.string().trim().min(1).max(64).describe(`The runner's name, unique on this server: ${RUNNER_NAME_RULE}. Registering an existing name again (with the same token) updates its version and sandbox.`),
  version: z.string().trim().min(1).max(100).describe("The runner program's version, e.g. 0.1.0."),
  sandbox: z.string().trim().min(1).max(200).nullable().optional().describe("The sandbox the runner runs in (its definition's name). Omitted or null when it has none."),
  sandbox_version: z.number().int().min(1).nullable().optional().describe("The version of that sandbox definition the runner was made from (its `version`). Only with `sandbox`; omitted or null when unknown."),
};
export type RegisterRunnerInput = z.infer<z.ZodObject<typeof registerRunnerShape>>;

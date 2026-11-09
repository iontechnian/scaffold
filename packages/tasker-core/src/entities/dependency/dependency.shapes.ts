import { z } from "zod";
import { taskRef } from "../../shared/zod-primitives.js";

export const setDependencyShape = {
  task: taskRef.describe("The task that is blocked."),
  depends_on: taskRef.describe("The task that must finish first."),
  remove: z.boolean().optional().describe("Remove the dependency instead of adding it."),
};

export type SetDependencyInput = z.infer<z.ZodObject<typeof setDependencyShape>>;

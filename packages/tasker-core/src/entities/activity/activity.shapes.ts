import { z } from "zod";
import { taskRef } from "../../shared/zod-primitives.js";

export const getActivityShape = {
  task: taskRef.optional(),
  space: z.string().optional(),
  actor: z.string().optional(),
  since: z.string().optional().describe("Activity id cursor (from a previous `cursor`) or ISO timestamp; returns only newer entries."),
  limit: z.number().int().min(1).max(500).optional().describe("Default 50."),
};

export type GetActivityInput = z.infer<z.ZodObject<typeof getActivityShape>>;

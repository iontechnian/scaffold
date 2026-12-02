import { z } from "zod";
import { taskRef } from "../../shared/zod-primitives.js";

export const getActivityShape = {
  task: taskRef.optional(),
  space: z.string().optional(),
  actor: z.string().optional(),
  subject: z
    .string()
    .regex(/^[a-z][a-z0-9+.-]*:\/\/\S*$/i, 'Expected a URI such as "task://tsk_...", "doc://arch/overview", or a prefix ending in "/" such as "doc://arch/".')
    .optional()
    .describe(
      'Only entries about this subject URI, e.g. "doc://arch/overview" or "task://tsk_...". End it with "/" to match every URI under that prefix, e.g. "doc://arch/" for a whole collection. Case-sensitive. Entries written before subjects existed have none, so use `task` / `space` for older task history.',
    ),
  since: z.string().optional().describe("Activity id cursor (from a previous `cursor`) or ISO timestamp; returns only newer entries."),
  limit: z.number().int().min(1).max(500).optional().describe("Default 50."),
};

export type GetActivityInput = z.infer<z.ZodObject<typeof getActivityShape>>;

import { z } from "zod";
import { taskRef } from "../../shared/zod-primitives.js";

export const getActivityShape = {
  task: taskRef.optional(),
  space: z.string().optional(),
  actor: z.string().optional(),
  subject: z
    .string()
    .regex(/^[a-z][a-z0-9+.-]*:\/\/\S*$/, 'Expected a URI with a lowercase scheme, such as "task://tsk_...", "doc://arch/overview", or a prefix ending in "/" such as "doc://arch/".')
    .optional()
    .describe(
      'Only entries about this subject URI, e.g. "doc://arch/overview", "task://WEB-12" or "space://WEB" (task and space refs are resolved to the ids entries are stored under; an unknown ref is NOT_FOUND). End it with "/" to match every URI under that prefix as written, e.g. "doc://arch/" for a whole collection or "task://" for every task. Case-sensitive. Entries written before subjects existed have none, so use `task` / `space` for older task history.',
    ),
  since: z.string().optional().describe("Activity id cursor (from a previous `cursor`) or ISO timestamp; returns only newer entries."),
  limit: z.number().int().min(1).max(500).optional().describe("Default 50."),
};

export type GetActivityInput = z.infer<z.ZodObject<typeof getActivityShape>>;

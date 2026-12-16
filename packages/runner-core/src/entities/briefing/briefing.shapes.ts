import { z } from "zod";

/** `GET /api/briefings/:task?comments=N`. */
export const getBriefingShape = {
  task: z.string().min(1).describe('The task to brief a build agent on: its ref (e.g. "WEB-12"), id (tsk_...) or task:// link. In the URL path a task:// link must be percent-encoded (task%3A%2F%2FWEB-12); the ref needs no encoding.'),
  comments: z.number().int().min(0).max(50).optional().describe("How many of the task's latest comments to include (default 10)."),
};
export type GetBriefingInput = z.infer<z.ZodObject<typeof getBriefingShape>>;

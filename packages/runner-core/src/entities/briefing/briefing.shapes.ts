import { z } from "zod";

/** `GET /api/briefings/:task?comments=N`. */
export const getBriefingShape = {
  task: z.string().min(1).describe('The task to brief a build agent on: its ref (e.g. "WEB-12") or task:// link.'),
  comments: z.number().int().min(0).max(50).optional().describe("How many of the task's latest comments to include (default 10)."),
};
export type GetBriefingInput = z.infer<z.ZodObject<typeof getBriefingShape>>;

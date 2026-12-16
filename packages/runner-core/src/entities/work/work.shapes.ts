import { z } from "zod";

/** `GET /api/runners/:runner/work?limit=N`. */
export const listWorkShape = {
  limit: z.number().int().min(1).max(200).optional().describe("At most this many tasks per space (default 50)."),
};
export type ListWorkInput = z.infer<z.ZodObject<typeof listWorkShape>>;

import { z } from "zod";

/** `POST /api/github/sync` and `scaffold-admin github sync [SPACE]`: sync pull requests now. */
export const syncNowShape = {
  space: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only the repo of this space (its key, e.g. WEB, or id). Omit to sync the repo of every non-archived space that has one."),
};
export type SyncNowInput = z.infer<z.ZodObject<typeof syncNowShape>>;

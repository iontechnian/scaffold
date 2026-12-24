import { z } from "zod";

/** `POST /api/github/backfill` and `scaffold github backfill [SPACE]`: link the pull requests tasks recorded in `metadata.pr` (GH-9). */
export const prBackfillShape = {
  space: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Only this space's tasks (its key, e.g. WEB, or id). Omit to backfill every non-archived space that has a GitHub repo."),
};
export type PrBackfillInput = z.infer<z.ZodObject<typeof prBackfillShape>>;

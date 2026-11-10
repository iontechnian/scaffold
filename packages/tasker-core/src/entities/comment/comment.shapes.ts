import { z } from "zod";
import { taskRef } from "../../shared/zod-primitives.js";
import { COMMENT_KINDS } from "./comment-kind.js";

export const addCommentShape = {
  task: taskRef,
  body: z.string().min(1).describe("Markdown."),
  kind: z
    .enum(COMMENT_KINDS)
    .optional()
    .describe("comment (default) | progress (work log) | question (needs a human) | decision | result (final outcome)."),
};

export type AddCommentInput = z.infer<z.ZodObject<typeof addCommentShape>>;

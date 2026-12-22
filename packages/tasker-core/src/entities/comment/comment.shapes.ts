import { z } from "zod";
import { taskRef } from "@scaffold/platform-core";
import { taskResponseDetails } from "../task/task.shapes.js";
import { COMMENT_KINDS } from "./comment-kind.js";

export const addCommentShape = {
  task: taskRef,
  body: z.string().min(1).describe("Markdown."),
  kind: z
    .enum(COMMENT_KINDS)
    .optional()
    .describe("comment (default) | progress (work log) | question (needs a human) | decision | result (final outcome)."),
};

/** How much of the new comment add_comment returns. Agent-facing only, like `taskResponseShape`: HTTP callers get the full comment. */
export const commentResponseShape = {
  detail: z
    .enum(taskResponseDetails)
    .default("compact")
    .describe('"compact" (default): the comment\'s id, task_ref, kind and created_at. "full": the whole comment, with its body, author and via.'),
};

export type AddCommentInput = z.infer<z.ZodObject<typeof addCommentShape>>;

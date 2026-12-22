import { actingAsShape, addCommentShape, commentResponseShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerCommentTools({ server, run }: McpContext) {
  server.registerTool(
    "add_comment",
    {
      title: "Comment on a task",
      description:
        "Add a markdown comment to a task. Use kind to signal intent: progress (work log), question (needs a human answer), decision (a choice and its rationale), result (final outcome). Returns the comment's id, task_ref, kind and created_at; pass detail: \"full\" for the whole comment.",
      inputSchema: { ...addCommentShape, ...commentResponseShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.comments.addComment(a)),
  );
}

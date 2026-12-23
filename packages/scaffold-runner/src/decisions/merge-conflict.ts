import { z } from "zod";
import type { ConflictCase } from "../repo/repo.js";
import { MERGE_NOT_REBASE } from "../prompts/build-prompt.js";
import type { TaskView } from "../scaffold/task-view.js";
import { clip, type DecisionCase } from "./decide.js";
import { replySchema } from "./reply-schema.js";

const reason = z.string().trim().min(1).max(4000);

/** A merge-conflict decision's reply: `resolve` (the agent fixed it in the worktree and committed the merge) or `park`. */
export const mergeConflictReply = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("resolve"), reason, payload: z.object({ summary: z.string().max(4000).optional() }).optional() }),
  z.object({ decision: z.literal("park"), reason, payload: z.unknown().optional() }),
]);
export type MergeConflictReply = z.infer<typeof mergeConflictReply>;

export const MERGE_CONFLICT_SCHEMA = replySchema(["resolve", "park"], { summary: { type: "string", maxLength: 4000, description: "resolve: how each conflicted file was resolved." } }, "Optional; for resolve, a summary of the resolution.");

/**
 * The merge-conflict decision point (runner.md §6, D75 (3)): merging `origin/main` into a waiting
 * PR's branch conflicted. The agent gets the task, both sides' changes to the conflicted files and
 * the conflict, with the merge in progress in the worktree. It may resolve it there (and commit the
 * merge) or park it for the person.
 */
export function mergeConflictCase(task: Pick<TaskView, "ref" | "title" | "description">, worktree: string, files: string[], diffs: ConflictCase): DecisionCase<MergeConflictReply> {
  const fence = (s: string) => "```diff\n" + clip(s, 15_000) + "\n```";
  return {
    point: "merge_conflict",
    key: `conflict:${[...files].sort().join(",")}`,
    reuseSince: null,
    writes: true,
    schema: MERGE_CONFLICT_SCHEMA,
    reply: mergeConflictReply,
    body: [
      `## The case: a merge conflict with main`,
      "",
      `The PR of ${task.ref} ("${task.title}") waits for the person's review, and main moved on. Merging origin/main into its branch in ${worktree} conflicted in: ${files.join(", ")}. The merge is in progress there.`,
      "",
      "### The task",
      "",
      clip(task.description ?? "(no description)", 6_000),
      "",
      "### The branch's own changes to those files (since it and main parted)",
      "",
      fence(diffs.ours),
      "",
      "### Main's changes to them",
      "",
      fence(diffs.theirs),
      "",
      "### The conflict as it is now",
      "",
      fence(diffs.conflict),
    ].join("\n"),
    guide: [
      "- **resolve**: the conflict is mechanical, or both sides' intent is clear. Resolve every conflicted file in the worktree keeping both sides' intent, `git add` them and commit the merge (`git -C <worktree> commit --no-edit`: a merge commit). " +
        MERGE_NOT_REBASE +
        " The runner checks the merge is complete, then runs the checks and a re-review. payload.summary: how you resolved each file.",
      "- **park**: the two sides clash in what they mean (a design choice, behaviour one of them removed), or you can't resolve it with confidence. Leave the merge as it is; say in reason what the person has to decide.",
    ].join("\n"),
  };
}

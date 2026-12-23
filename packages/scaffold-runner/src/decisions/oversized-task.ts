import type { RunStageDTO } from "@scaffold/runner-core";
import { z } from "zod";
import type { TaskView } from "../scaffold/task-view.js";
import { clip, type DecisionCase } from "./decide.js";
import { replySchema } from "./reply-schema.js";

const reason = z.string().trim().min(1).max(4000);

/** One part of a split: a new subtask of the task. */
export const splitPart = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(4_000),
  after_previous: z.boolean().optional(),
});

/** An oversized task's reply: `split` (the parts to create) or `park`. */
export const oversizedTaskReply = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("split"), reason, payload: z.object({ tasks: z.array(splitPart).min(2).max(8) }) }),
  z.object({ decision: z.literal("park"), reason, payload: z.unknown().optional() }),
]);
export type OversizedTaskReply = z.infer<typeof oversizedTaskReply>;

/** A split's payload in the JSON schema: shared by the oversized-task and stuck points. */
export const SPLIT_PAYLOAD_SCHEMA = {
  tasks: {
    type: "array",
    minItems: 2,
    maxItems: 8,
    description: "split: the parts, 2 to 8, in the order to build them.",
    items: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 300, description: "At most 300 characters." },
        description: { type: "string", minLength: 1, maxLength: 4_000, description: "Markdown, at most 4000 characters: what this part does and its own \"Done when:\" line." },
        after_previous: { type: "boolean", description: "True when this part needs the previous one done first." },
      },
      required: ["title", "description"],
    },
  },
};

export const OVERSIZED_TASK_SCHEMA = replySchema(["split", "park"], SPLIT_PAYLOAD_SCHEMA, "Required for split, with tasks (2 to 8 parts); a split without it is rejected. Leave it out for park.");

/** Why the run is at this point: the build agent said blocked (the retry limit is the stuck point's, `stuck.ts`, RUN-24). */
export type OversizedTrigger = { kind: "blocked"; summary: string };

/**
 * The oversized-task decision point (runner.md §6): a task much bigger than described (the build
 * agent answered blocked). The agent gets the task and the run's history, and splits the task into
 * subtasks or parks it. A build stuck at the retry limit is the stuck point's (`stuck.ts`).
 */
export function oversizedTaskCase(task: Pick<TaskView, "ref" | "title" | "description">, stages: RunStageDTO[], trigger: OversizedTrigger, pr: string | null, reuseSince: string | null): DecisionCase<OversizedTaskReply> {
  const history = stages.map((s) => `${s.seq}. ${s.stage} ${s.status}${s.summary ? `: ${s.summary}` : ""}`).join("\n");
  return {
    point: "oversized_task",
    key: `oversized:${trigger.kind}`,
    reuseSince,
    schema: OVERSIZED_TASK_SCHEMA,
    reply: oversizedTaskReply,
    body: [
      "## The case: a task too big, or blocked",
      "",
      `The build agent stopped on ${task.ref} ("${task.title}") and answered blocked: ${trigger.summary}`,
      ...(pr ? ["", `Its work so far is on ${pr}; the PR stays open either way.`] : []),
      "",
      "### The task",
      "",
      clip(task.description ?? "(no description)", 10_000),
      "",
      "### The run so far (its stages)",
      "",
      clip(history, 8_000),
    ].join("\n"),
    guide: [
      "- **split**: the task is several pieces of work, each buildable and checkable on its own. payload.tasks: the parts in build order, each with a title, a description with its own \"Done when:\" line, and after_previous when it needs the part before it. They become subtasks of the task, which the runner builds; the task itself waits for them. Split only when the parts are clear from the task and its docs.",
      "- **park**: the task is blocked on something only the person can settle (a missing decision, access, a contradiction), or the task is blocked for a reason splitting wouldn't fix. Your reason goes in the comment under the build agent's answer, which the comment shows in full: say only what the person should decide or do, in at most about three sentences.",
    ].join("\n"),
  };
}

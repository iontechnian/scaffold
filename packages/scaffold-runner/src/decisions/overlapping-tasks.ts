import { z } from "zod";
import type { TaskView } from "../scaffold/task-view.js";
import { clip, decide, type DecisionCase } from "./decide.js";
import type { RunContext } from "../run/run-context.js";
import { replySchema } from "./reply-schema.js";

const reason = z.string().trim().min(1).max(4000);

/** Two tasks' reply: `serialize` (one after the other), `parallel`, or `park`. */
export const overlappingTasksReply = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("serialize"), reason, payload: z.unknown().optional() }),
  z.object({ decision: z.literal("parallel"), reason, payload: z.unknown().optional() }),
  z.object({ decision: z.literal("park"), reason, payload: z.unknown().optional() }),
]);
export type OverlappingTasksReply = z.infer<typeof overlappingTasksReply>;

export const OVERLAPPING_TASKS_SCHEMA = replySchema(["serialize", "parallel", "park"], null, "");

/** One of the two tasks, with the files it touched before (its earlier PRs, or the files its description names). */
export interface OverlapSide {
  task: Pick<TaskView, "ref" | "title" | "description">;
  files: string[];
}

/**
 * The overlapping-tasks decision point (runner.md §6, D76 (1)): before the runner starts a second
 * task beside one it is building, whether the two can run together. Recorded on the open run of the
 * task already being built (D78 (5)). The runner calls it once its concurrency rises above 1.
 */
export function overlappingTasksCase(building: OverlapSide, next: OverlapSide): DecisionCase<OverlappingTasksReply> {
  const side = (label: string, s: OverlapSide) => [
    `### ${label}: ${s.task.ref} ("${s.task.title}")`,
    "",
    clip(s.task.description ?? "(no description)", 6_000),
    "",
    `Files it touched before: ${s.files.length ? s.files.join(", ") : "none known"}`,
  ];
  return {
    point: "overlapping_tasks",
    key: `overlap:${next.task.ref}`,
    reuseSince: null,
    schema: OVERLAPPING_TASKS_SCHEMA,
    reply: overlappingTasksReply,
    body: ["## The case: two tasks that may touch the same files", "", ...side("Being built", building), "", ...side("Next", next)].join("\n"),
    guide: [
      "- **serialize**: they are likely to change the same files or the same behaviour, so their PRs would conflict: the next one waits until the first is handed off.",
      "- **parallel**: they touch different parts (or only add files, or only one-line registrations): both run at once.",
      "- **park**: the two contradict each other, so the person should look first.",
    ].join("\n"),
  };
}

/**
 * Asks whether `next` may run beside the task of `ctx` (the run being built). Anything but a valid
 * `parallel` (park, an invalid reply, a stop) means serialize: running them together is the risk.
 */
export async function decideOverlap(ctx: RunContext, building: OverlapSide, next: OverlapSide): Promise<{ parallel: boolean; reason: string }> {
  const d = await decide(ctx, overlappingTasksCase(building, next));
  if (d.kind === "aborted") return { parallel: false, reason: "the decision agent was stopped" };
  if (d.kind === "park") return { parallel: false, reason: d.reason };
  return { parallel: d.reply.decision === "parallel", reason: d.reply.reason };
}

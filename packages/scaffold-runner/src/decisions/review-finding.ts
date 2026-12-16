import { z } from "zod";
import type { Finding } from "../review/findings.js";
import type { TaskView } from "../scaffold/task-view.js";
import { clip, type DecisionCase } from "./decide.js";
import { replySchema } from "./reply-schema.js";

const reason = z.string().trim().min(1).max(4000);

/** A disputed finding's reply: `follow_up` (the build agent fixes it after all), `defer` (a new task), `dismiss`, or `park`. */
export const reviewFindingReply = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("follow_up"), reason, payload: z.unknown().optional() }),
  z.object({
    decision: z.literal("defer"),
    reason,
    payload: z.object({ title: z.string().trim().min(1).max(300), description: z.string().trim().min(1).max(8_000) }),
  }),
  z.object({ decision: z.literal("dismiss"), reason, payload: z.unknown().optional() }),
  z.object({ decision: z.literal("park"), reason, payload: z.unknown().optional() }),
]);
export type ReviewFindingReply = z.infer<typeof reviewFindingReply>;

export const REVIEW_FINDING_SCHEMA = replySchema(
  ["follow_up", "defer", "dismiss", "park"],
  {
    title: { type: "string", minLength: 1, maxLength: 300, description: "defer: the new task's title, at most 300 characters." },
    description: { type: "string", minLength: 1, maxLength: 8_000, description: "defer: the new task's description in markdown, at most 8000 characters: the finding, where, and what done looks like." },
  },
  "Required for defer, with both title and description (the new task); a defer without them is rejected. Leave it out otherwise.",
);

/** The finding the build agent disputed, as the review gave it (or just its title, when the notes lost it). */
export interface DisputedFinding {
  finding: Finding | { title: string };
  /** The build agent's reason for leaving it. */
  reason: string;
}

/**
 * The review-finding decision point (runner.md §6): the build agent left a review finding unfixed,
 * calling it wrong or out of scope. The agent gets the task, the finding with both sides' reasons,
 * and the PR's diff, and settles it.
 */
export function reviewFindingCase(task: Pick<TaskView, "ref" | "title" | "description">, pr: string, d: DisputedFinding, diff: string, reuseSince: string | null): DecisionCase<ReviewFindingReply> {
  const f = d.finding;
  const where = "file" in f && f.file ? ` (\`${f.file}${f.line ? `:${f.line}` : ""}\`)` : "";
  return {
    point: "review_finding",
    key: `finding:${f.title}`,
    reuseSince,
    schema: REVIEW_FINDING_SCHEMA,
    reply: reviewFindingReply,
    body: [
      "## The case: a disputed review finding",
      "",
      `The runner's review of ${pr} for ${task.ref} ("${task.title}") raised a finding the build agent left unfixed.`,
      "",
      "### The task",
      "",
      clip(task.description ?? "(no description)", 6_000),
      "",
      "### The finding",
      "",
      `**${f.title}**${where}${"severity" in f ? `, ${f.severity}` : ""}`,
      "",
      "detail" in f ? f.detail : "(only its title was kept; the full finding is in the runner's review comment on the PR)",
      "",
      "### The build agent's reason for leaving it",
      "",
      d.reason,
      "",
      "### The PR's diff against main",
      "",
      "```diff\n" + clip(diff) + "\n```",
    ].join("\n"),
    guide: [
      "- **follow_up**: the finding is right and in the task's scope: the build agent must fix it in this PR.",
      "- **defer**: the finding is right but outside this task's scope (its \"Done when\" line, the docs it names): it becomes a new task. payload: { title, description } of that task.",
      "- **dismiss**: the finding is wrong, or not worth acting on: the PR goes on without it.",
      "- **park**: it needs the person (a design choice the task doesn't settle).",
    ].join("\n"),
  };
}

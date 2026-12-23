import type { RunStageDTO } from "@scaffold/runner-core";
import { z } from "zod";
import type { Finding } from "../review/findings.js";
import type { TaskView } from "../scaffold/task-view.js";
import { currentRound } from "../run/next-step.js";
import { clip, type DecisionCase } from "./decide.js";
import { SPLIT_PAYLOAD_SCHEMA, splitPart } from "./oversized-task.js";
import { replySchema } from "./reply-schema.js";
import { SUMMARY } from "../run/stage-summaries.js";

const reason = z.string().trim().min(1).max(4000);

const parkReply = z.object({ decision: z.literal("park"), reason, payload: z.unknown().optional() });
const splitReply = z.object({ decision: z.literal("split"), reason, payload: z.object({ tasks: z.array(splitPart).min(2).max(8) }) });
const handBackReply = z.object({ decision: z.literal("hand_back"), reason, payload: z.unknown().optional() });

/** A stuck run's reply: `park` (a question for the person), `split` (the parts to create) or `hand_back` (one more attempt). */
export const stuckReply = z.discriminatedUnion("decision", [parkReply, splitReply, handBackReply]);
export type StuckReply = z.infer<typeof stuckReply>;
/** The reply once the task was handed back before: `hand_back` isn't offered again. */
export const stuckReplyNoHandBack: z.ZodType<StuckReply> = z.discriminatedUnion("decision", [parkReply, splitReply]);

const PAYLOAD_HELP = "Required for split, with tasks (2 to 8 parts); a split without it is rejected. Leave it out otherwise.";
export const STUCK_SCHEMA = replySchema(["park", "split", "hand_back"], SPLIT_PAYLOAD_SCHEMA, PAYLOAD_HELP);
export const STUCK_SCHEMA_NO_HAND_BACK = replySchema(["park", "split"], SPLIT_PAYLOAD_SCHEMA, PAYLOAD_HELP);

/** Why the run is stuck: the retry limit, and the last failing stage's summary. */
export interface StuckTrigger {
  retryLimit: number;
  summary: string;
}

/**
 * What the runner kept about the failures (`run-notes.ts`): the last failed local check's output and
 * the last review's findings, and whether an earlier run of the task was handed back already (then
 * `hand_back` isn't offered).
 */
export interface StuckNotes {
  checkOutput?: string | null;
  findings?: Finding[] | null;
  handedBack?: boolean;
}

/**
 * The local check output to show as the last failure's: only when the run's last stage is that
 * failed local check. The notes keep the output of the last failed local check, which is an earlier
 * try's when CI went red since or a review failed after a passing check.
 */
function lastCheckOutput(stages: RunStageDTO[], output: string | null | undefined): string {
  const last = stages.at(-1);
  const local = last?.stage === "check" && last.status === "failed" && !!last.summary?.startsWith(SUMMARY.checksFailed);
  if (!local) return `(the last failure wasn't a local check: ${last ? `${last.stage} failed: ${last.summary ?? "(no summary)"}` : "none recorded"}; the tries above say what failed)`;
  return output ? ["```", clip(output, 8_000), "```"].join("\n") : "(not kept; the summaries above say what failed)";
}

/**
 * What failed in each try of the current round: every failed check or review with its summary, and
 * the follow-up that answered it. Stage summaries hold up to 500 characters each.
 */
export function failedRounds(stages: RunStageDTO[]): string {
  const lines: string[] = [];
  let tries = 0;
  for (const s of currentRound(stages)) {
    if ((s.stage === "check" || s.stage === "review") && s.status === "failed") lines.push(`- Try ${++tries}: ${s.stage} failed: ${s.summary ?? "(no summary)"}`);
    else if (s.stage === "follow-up" && s.status === "succeeded" && tries > 0) lines.push(`  - follow-up: ${s.summary ?? "(no summary)"}`);
  }
  return lines.join("\n") || "(no failed checks or reviews recorded in this round)";
}

/**
 * The stuck point (runner.md §6, RUN-24): a run that reached the retry limit (D76 (4)) with checks
 * or findings still failing. The agent gets the task, what failed in each try, the last check's
 * output and the last findings, so it can tell failures of the task's code from the environment's
 * (timeouts under load, a flaky test, a broken main), and parks with a question, splits a task
 * that really is too big, or hands it back for one more attempt.
 */
export function stuckCase(task: Pick<TaskView, "ref" | "title" | "description">, stages: RunStageDTO[], trigger: StuckTrigger, notes: StuckNotes, pr: string | null, reuseSince: string | null): DecisionCase<StuckReply> {
  const history = stages.map((s) => `${s.seq}. ${s.stage} ${s.status}${s.summary ? `: ${s.summary}` : ""}`).join("\n");
  const handBack = !notes.handedBack;
  const findings = (notes.findings ?? []).map((f) => `- **${f.title}** (${f.severity}${f.file ? `, ${f.file}${f.line ? `:${f.line}` : ""}` : ""}): ${f.detail}`).join("\n");
  return {
    point: "stuck",
    key: "stuck:retry-limit",
    reuseSince,
    schema: handBack ? STUCK_SCHEMA : STUCK_SCHEMA_NO_HAND_BACK,
    reply: handBack ? stuckReply : stuckReplyNoHandBack,
    body: [
      "## The case: a build stuck at the retry limit",
      "",
      `${task.ref} ("${task.title}") reached the retry limit (${trigger.retryLimit} follow-ups for findings or failing checks) without passing. The last failure: ${trigger.summary}`,
      ...(pr ? ["", `Its work so far is on ${pr}; the PR stays open either way.`] : []),
      "",
      "Decide whether the failures are the task's own (its code, or a task too big to get right in one go) or the environment's (a test that times out under load, a flaky or unrelated test, a failure on main the diff doesn't touch). Compare what failed with what the task changes.",
      "",
      "### What failed, try by try",
      "",
      clip(failedRounds(stages), 8_000),
      "",
      "### The last failure's local check output",
      "",
      lastCheckOutput(stages, notes.checkOutput),
      "",
      "### The last review's findings",
      "",
      findings ? clip(findings, 8_000) : "(none kept)",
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
      "- **park**: the person has to look: a failure in the task's own code the follow-ups couldn't fix, a missing decision, or an environment problem that won't pass by itself. Your reason becomes the question the person reads, beside the last failure the comment already shows: in at most about three sentences, say whether it looks like the task's code or the environment and what the person should do, without restating the failures.",
      "- **split**: only when the task really is several pieces of work, each buildable and checkable on its own, and its size is why it doesn't get there. payload.tasks: the parts in build order, each with a title, a description with its own \"Done when:\" line, and after_previous when it needs the part before it. They become subtasks of the task, which waits for them. Don't split for failures that aren't the task's.",
      handBack
        ? "- **hand_back**: the code looks sound and the failures are the environment's and likely to pass later (timeouts under load, a flaky test). The task goes back to To Do for one more attempt, with your reason as a comment. Only once per task."
        : "- hand_back isn't available: an earlier run of this task was handed back already and got stuck again. If the failures are the environment's, park and say so, so the person can fix it.",
    ].join("\n"),
  };
}

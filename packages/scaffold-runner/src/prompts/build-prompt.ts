import { namedDocs } from "./named-docs.js";

export interface BuildPromptInput {
  ref: string;
  worktree: string;
  branch: string;
  description: string | null;
  /** Where the agent writes the PR body. */
  bodyFile: string;
  /** The briefing's markdown (RUN-8), or null when off or not fetched. */
  briefing: string | null;
  /** For a later attempt: where the earlier one's work is (its PR, or the worktree's commits). */
  earlier?: string | null;
  /** How many items the task's checklist has (RUN-25); the prompt asks for them to be ticked when there are any. */
  checklist?: number;
}

/** The answer a build or follow-up agent gives at the end (structured output). */
export const BUILD_REPLY_SCHEMA = {
  type: "object",
  properties: {
    status: {
      type: "string",
      enum: ["done", "blocked", "already_done"],
      description: "done: the work is committed in the worktree. blocked: it can't be done as described; say why in summary. already_done (first build only): nothing needs building because the task's Done when is already met on main; say how you checked in summary.",
    },
    summary: { type: "string", description: "What changed, why it is blocked, or how you checked it is already done, in a few sentences." },
    disputed: {
      type: "array",
      description: "Review findings you left unchanged because you think they are wrong or out of scope, each with why.",
      items: { type: "object", properties: { finding: { type: "string" }, reason: { type: "string" } }, required: ["finding", "reason"] },
    },
    checklist_done: {
      type: "array",
      description: "The task's checklist items you finished (their ids, chk_..., as get_task shows them), whether or not you ticked them already.",
      items: { type: "string" },
    },
    checklist_left: {
      type: "array",
      description: "The task's checklist items left open (id or exact text), each with why.",
      items: { type: "object", properties: { item: { type: "string" }, reason: { type: "string" } }, required: ["item", "reason"] },
    },
  },
  required: ["status", "summary"],
} as const;

export interface BuildReply {
  /** `already_done` (RUN-29): the task's Done when is met already, nothing built; the runner closes the run without a check, review or hand-off. */
  status: "done" | "blocked" | "already_done";
  summary: string;
  disputed?: { finding: string; reason: string }[];
  /** Checklist items the agent reports finished, and left open with why (RUN-25); absent when it said nothing about them. */
  checklistDone?: string[];
  checklistLeft?: { item: string; reason: string }[];
}

/** Reads a build agent's structured answer; anything malformed counts as blocked. */
export function buildReply(structured: unknown): BuildReply {
  const r = structured as Partial<BuildReply> | null;
  if (!r || (r.status !== "done" && r.status !== "blocked" && r.status !== "already_done") || typeof r.summary !== "string") return { status: "blocked", summary: "The agent's answer didn't match the expected shape." };
  const raw = structured as { checklist_done?: unknown; checklist_left?: unknown };
  const reply: BuildReply = { status: r.status, summary: r.summary, disputed: Array.isArray(r.disputed) ? r.disputed.filter((d) => d && typeof d.finding === "string") : [] };
  if (Array.isArray(raw.checklist_done)) reply.checklistDone = raw.checklist_done.filter((d): d is string => typeof d === "string");
  if (Array.isArray(raw.checklist_left))
    reply.checklistLeft = raw.checklist_left.filter((d): d is { item: string; reason: string } => !!d && typeof d.item === "string").map((d) => ({ item: d.item, reason: typeof d.reason === "string" ? d.reason : "" }));
  return reply;
}

/**
 * How an agent brings main in (RUN-28): a merge commit, never a rewrite. `ship` never force-pushes,
 * so a rebased or amended branch can't be pushed and the run parks with the work stranded in the
 * worktree (seen on SCAFF-37). The build, every follow-up and the merge-conflict decision say it.
 */
export const MERGE_NOT_REBASE =
  "To bring main into the branch, git merge origin/main and commit the merge; never rebase, reset or amend commits that are already pushed (on origin/<branch>), because the runner's push is never forced and a rewritten branch can't be pushed.";

/** What every build and follow-up agent must not do, since the runner does it, and how it keeps the branch pushable. */
export const RUNNER_OWNS = `Commit your work but don't push, open or merge a PR, run /code-review, or change the task's status: the runner checks, pushes, reviews and hands off. ${MERGE_NOT_REBASE}`;

/**
 * Who checks what (decisions.md D91, amended by D92): the agent runs the quick check, the tests of
 * the packages it changed, which take turns on the sandbox's Postgres with every other test run (an
 * advisory lock in vitest's global setup); the runner's check stage runs the full one, once per round.
 */
export const AGENT_CHECK =
  "Run node scripts/task/check.mjs --quick from the worktree (build, typecheck and the tests of the packages you changed), not the full check: the runner runs the full check (the smoke test, every package) after you. Its tests take turns with every other test run on the sandbox's Postgres, the runner's included, so it may wait a few minutes: run it in the background rather than with a short timeout.";

/**
 * The task's checklist (RUN-25): the agent ticks each item as it finishes it, as the scaffold MCP
 * server's instructions say, and reports what is done and what is left, which the runner ticks as a
 * backstop and names in the result comment at hand-off.
 */
export const CHECKLIST_NOTE =
  "The task has a checklist: tick each item with edit_checklist as soon as it's done, and in your answer list the items you finished under checklist_done (their ids) and each item left open, with why, under checklist_left.";

/** The same for a follow-up, whose session may not know whether the task has one. */
export const CHECKLIST_FOLLOW_UP =
  "If the task has a checklist, tick the items this work finishes with edit_checklist, and in your answer list every item now finished under checklist_done and each still open, with why, under checklist_left.";

/**
 * The `already_done` answer (RUN-29): a task whose Done when is met already (its subtasks merged,
 * another PR) has nothing to build, and isn't blocked either; the runner moves it to review with one
 * short comment, without a decision agent, check, review or hand-off.
 */
export const ALREADY_DONE_NOTE =
  "If nothing needs building because the task's Done when is already met on main (by its merged subtasks or another PR, say), commit nothing and answer with status already_done, saying how you checked in a few sentences.";

/**
 * The first build agent's prompt (decisions.md D76 (5)): short, naming the task, the workflow and
 * the docs the task names; the briefing (RUN-8) after it.
 */
export function buildPrompt(i: BuildPromptInput): string {
  const docs = namedDocs(i.description ?? "");
  const lines = [
    `First build of ${i.ref}, started by the scaffold runner in the sandbox (SANDBOX=1); no person or coordinator is watching.`,
    `Read docs/task-workflow.md and follow its step 3 ("Build it"). The runner did steps 1 and 2: the task is claimed and its worktree is ${i.worktree} (branch ${i.branch}), installed and built. Work only there, with absolute paths.`,
    `${RUNNER_OWNS} Before you finish: ${AGENT_CHECK} Write the PR body (summary, how it was checked) to ${i.bodyFile}.`,
    "If the task can't be built as described (too thin, blocked, much bigger than described), stop and answer with status blocked and why.",
  ];
  // Not on a later attempt: the earlier one's work is unmerged, so it goes through the checks and the hand-off (RUN-29).
  if (!i.earlier) lines.push(ALREADY_DONE_NOTE);
  if (i.checklist) lines.push(CHECKLIST_NOTE);
  if (i.earlier) lines.push(`An earlier attempt was parked and left work (${i.earlier}): read the task's latest comments, the runner's question and its answer included, and build on that work.`);
  if (docs.length) lines.push(`Design notes and decisions the task names: ${docs.join(", ")}.`);
  return i.briefing ? `${lines.join("\n")}\n\n${i.briefing}` : lines.join("\n");
}

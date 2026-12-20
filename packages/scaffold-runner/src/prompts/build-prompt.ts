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
}

/** The answer a build or follow-up agent gives at the end (structured output). */
export const BUILD_REPLY_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["done", "blocked"], description: "done: the work is committed in the worktree. blocked: it can't be done as described; say why in summary." },
    summary: { type: "string", description: "What changed, or why it is blocked, in a few sentences." },
    disputed: {
      type: "array",
      description: "Review findings you left unchanged because you think they are wrong or out of scope, each with why.",
      items: { type: "object", properties: { finding: { type: "string" }, reason: { type: "string" } }, required: ["finding", "reason"] },
    },
  },
  required: ["status", "summary"],
} as const;

export interface BuildReply {
  status: "done" | "blocked";
  summary: string;
  disputed?: { finding: string; reason: string }[];
}

/** Reads a build agent's structured answer; anything malformed counts as blocked. */
export function buildReply(structured: unknown): BuildReply {
  const r = structured as Partial<BuildReply> | null;
  if (!r || (r.status !== "done" && r.status !== "blocked") || typeof r.summary !== "string") return { status: "blocked", summary: "The agent's answer didn't match the expected shape." };
  return { status: r.status, summary: r.summary, disputed: Array.isArray(r.disputed) ? r.disputed.filter((d) => d && typeof d.finding === "string") : [] };
}

/** What every build and follow-up agent must not do, since the runner does it. */
export const RUNNER_OWNS =
  "Commit your work but don't push, open or merge a PR, run /code-review, or change the task's status: the runner checks, pushes, reviews and hands off.";

/**
 * Who checks what (decisions.md D91): the agent runs the quick check, which never touches the
 * sandbox's Postgres; the runner's check stage runs the full one, once per round.
 */
export const AGENT_CHECK =
  "Run node scripts/task/check.mjs --quick from the worktree (build, typecheck and the SQLite tests of the packages you changed), not the full check: the runner runs the full check (Postgres, the smoke test, every package) after you.";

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
  if (i.earlier) lines.push(`An earlier attempt was parked and left work (${i.earlier}): read the task's latest comments, the runner's question and its answer included, and build on that work.`);
  if (docs.length) lines.push(`Design notes and decisions the task names: ${docs.join(", ")}.`);
  return i.briefing ? `${lines.join("\n")}\n\n${i.briefing}` : lines.join("\n");
}

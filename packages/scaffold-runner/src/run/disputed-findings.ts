import type { UsageLimit } from "../agents/usage-limit.js";
import { decide } from "../decisions/decide.js";
import { reviewFindingCase, type DisputedFinding } from "../decisions/review-finding.js";
import type { Finding } from "../review/findings.js";
import type { RunContext } from "./run-context.js";

/** How the disputed findings of one follow-up were settled (runner.md §6's review-finding point). */
export interface Settlement {
  /** Findings the decision agent upheld: the build agent fixes them after all. */
  upheld: DisputedFinding[];
  dismissed: { title: string; reason: string }[];
  deferred: { title: string; ref: string; reason: string }[];
  /** Why one was parked (the agent's park, or an invalid reply); the rest aren't asked. */
  parked: string | null;
  /** The runner stopped a decision agent (a shutdown). */
  aborted: boolean;
  /** The usage limit that stopped a decision agent (RUN-26), when one did. */
  limit?: UsageLimit | null;
}

/** A deferred finding's task, unless an open task with its title is in the space already (a restart after creating it, or the same work filed before). */
async function deferTask(ctx: RunContext, title: string, description: string, reason: string): Promise<string> {
  const { api } = ctx.deps;
  const same = (await api.findTasks(ctx.task.space, title)).find((t) => t.title.trim().toLowerCase() === title.trim().toLowerCase());
  if (same) return same.ref;
  const body = `${description}\n\nDeferred from the runner's review of ${ctx.run.pr ?? ctx.ref} (${ctx.label}) by a decision agent: ${reason}`;
  const created = await api.createTasks({ space: ctx.task.space, ...(ctx.task.list_id ? { list: ctx.task.list_id } : {}), tasks: [{ title, description: body }] });
  return created.created[0]!.ref;
}

/**
 * Settles the findings a build agent disputed in a follow-up (D82 (2)): one decision agent per
 * finding, with the task, the finding, both reasons and the PR's diff. `defer` creates the new task
 * in the task's list, `dismiss` drops the finding, `follow_up` hands it back to the build agent; the
 * first `park` (or invalid reply) stops there and parks the run.
 */
export async function settleDisputed(ctx: RunContext, disputed: { finding: string; reason: string }[]): Promise<Settlement> {
  const out: Settlement = { upheld: [], dismissed: [], deferred: [], parked: null, aborted: false };
  const known = ctx.notes.findings ?? [];
  const diff = await ctx.deps.repo.diff(ctx.ref);
  // Decisions recorded since the last review began are this round's (reused after a restart).
  const since = ctx.run.stages.findLast((s) => s.stage === "review")?.started_at ?? null;
  for (const d of disputed) {
    const finding: Finding | { title: string } = known.find((f) => f.title === d.finding) ?? { title: d.finding };
    const one: DisputedFinding = { finding, reason: d.reason };
    const r = await decide(ctx, reviewFindingCase(ctx.task, ctx.run.pr ?? "the PR", one, diff, since));
    if (r.kind === "aborted") return { ...out, aborted: true, limit: r.limit ?? null };
    if (r.kind === "park") return { ...out, parked: `"${d.finding}": ${r.reason}` };
    const reply = r.reply;
    if (reply.decision === "follow_up") out.upheld.push(one);
    else if (reply.decision === "dismiss") out.dismissed.push({ title: d.finding, reason: reply.reason });
    else if (reply.decision === "defer") out.deferred.push({ title: d.finding, ref: await deferTask(ctx, reply.payload.title, reply.payload.description, reply.reason), reason: reply.reason });
  }
  return out;
}

/** "1 dismissed, 1 deferred to WEB-7, 1 upheld", for the stage's summary. */
export function settlementLine(s: Settlement): string {
  return [
    s.dismissed.length ? `${s.dismissed.length} dismissed` : "",
    s.deferred.length ? `${s.deferred.length} deferred to ${s.deferred.map((d) => d.ref).join(", ")}` : "",
    s.upheld.length ? `${s.upheld.length} upheld and fixed` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The comment (on the PR and the task) that says how the disputed findings were settled, so the re-review and the person see it. */
export function settlementComment(s: Settlement, label: string): string {
  return [
    `**Disputed findings settled** by decision agents (${label}):`,
    "",
    ...s.dismissed.map((d) => `- Dismissed: **${d.title}**: ${d.reason}`),
    ...s.deferred.map((d) => `- Deferred to ${d.ref}: **${d.title}**: ${d.reason}`),
    ...s.upheld.map((d) => `- Upheld, so the build agent fixes it: **${d.finding.title}**`),
  ].join("\n");
}

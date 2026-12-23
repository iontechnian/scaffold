import { decide } from "../decisions/decide.js";
import { oversizedTaskCase, type OversizedTrigger } from "../decisions/oversized-task.js";
import type { z } from "zod";
import type { splitPart } from "../decisions/oversized-task.js";
import { park } from "./park.js";
import { withoutTags } from "./stage-summaries.js";
import { rethrowTransient } from "../scaffold/transient.js";
import type { RunContext } from "./run-context.js";

/**
 * Creates a split's parts as subtasks of the task, in order, each part with `after_previous`
 * depending on the one before; a part whose title is a subtask already (a restart after creating
 * it) isn't created again. Returns the parts' refs.
 */
async function createParts(ctx: RunContext, parts: z.infer<typeof splitPart>[], reason: string): Promise<{ refs: string[]; backlog: boolean }> {
  const { api } = ctx.deps;
  const existing = new Map((ctx.task.subtasks ?? []).map((t) => [t.title.trim().toLowerCase(), t.ref]));
  const refs: string[] = [];
  let backlog = false;
  for (const p of parts) {
    let ref = existing.get(p.title.trim().toLowerCase());
    if (!ref) {
      const prev = refs.at(-1);
      const description = `${p.description}\n\nSplit from ${ctx.ref} by the runner's decision agent (${ctx.label}): ${reason}`;
      // The space's default status: Backlog when new_tasks_start_in_backlog is on, for a person to release.
      const made = (await api.createTasks({ parent: ctx.ref, tasks: [{ title: p.title, description, ...(p.after_previous && prev ? { depends_on: [prev] } : {}) }] })).created[0]!;
      ref = made.ref;
      if (made.status_category === "backlog") backlog = true;
    }
    refs.push(ref);
  }
  return { refs, backlog };
}

/**
 * Acts on a decision agent's `split` (the oversized-task and stuck points): creates the parts as
 * subtasks of the task, moves the task back to To Do (where it waits for them: a task with open
 * subtasks isn't ready), and ends the run `closed`; the worktree and any PR stay for the task's next
 * attempt.
 */
export async function splitTask(ctx: RunContext, why: string, parts: z.infer<typeof splitPart>[], reason: string): Promise<void> {
  const { api, log } = ctx.deps;
  const { refs, backlog } = await createParts(ctx, parts, reason);
  const list = parts.map((p, i) => `- ${refs[i]}: ${p.title}${p.after_previous && i > 0 ? ` (after ${refs[i - 1]})` : ""}`).join("\n");
  await api.addComment(
    ctx.ref,
    [
      `**The runner split ${ctx.ref}** (${ctx.label}): ${withoutTags(why)}. A decision agent split it into subtasks:`,
      "",
      list,
      "",
      `Why: ${reason}`,
      "",
      `The task goes back to To Do and waits for its subtasks; ${backlog ? "they start in Backlog (the space's new_tasks_start_in_backlog), so release them for the runner to build them" : "the runner builds them as released work"}.${ctx.run.pr ? ` Its PR ${ctx.run.pr} stays open, and the task's next attempt builds on it.` : ""}`,
    ].join("\n"),
    "decision",
  );
  await releaseToTodo(ctx);
  await api.updateRun(ctx.run.id, { status: "closed", reason: `split into ${refs.join(", ")}`.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
  log.info(`${ctx.label}: split into ${refs.join(", ")}`);
}

/**
 * Releases the task to To Do before its run ends: a transient failure leaves the run open, and the
 * next drive reuses the recorded decision (a split's parts aren't created twice). Another failure
 * is logged, and the task is released as it is.
 */
export async function releaseToTodo(ctx: RunContext): Promise<void> {
  const { api, log } = ctx.deps;
  await api.releaseTask(ctx.ref, { status: "todo" }).catch(async (e) => {
    rethrowTransient(e);
    log.error(`${ctx.label}: not moved back to To Do (${(e as Error).message}); releasing it as it is`);
    await api.releaseTask(ctx.ref).catch((re) => {
      rethrowTransient(re);
      log.error(`${ctx.label}: not released: ${(re as Error).message}`);
    });
  });
}

/**
 * The oversized-task point (runner.md §6, D82 (3)): a build that answered blocked asks a decision
 * agent before parking. `split` acts through `splitTask`. `park` (or an invalid reply) parks as
 * before, with the agent's reason. A stop leaves the run as it was: the next drive asks again.
 */
export async function oversizedOrPark(ctx: RunContext, why: string, trigger: OversizedTrigger, short?: string): Promise<void> {
  const since = ctx.run.stages.at(-1)?.ended_at ?? null;
  const d = await decide(ctx, oversizedTaskCase(ctx.task, ctx.run.stages, trigger, ctx.run.pr, since));
  if (d.kind === "aborted") return;
  // The heading's short form (RUN-29) keeps the decision agent's reason; the build's answer is the detail under it.
  const parkWith = (said: string) => park(ctx, `${why}; ${said}`, { question: true, ...(short ? { short: `${short}; ${said}` } : {}) });
  if (d.kind === "park") return parkWith(`a decision agent ${d.invalid ? "couldn't decide" : "parked it"}: ${d.reason}`);
  if (d.reply.decision !== "split") return parkWith(`a decision agent parked it: ${d.reply.reason}`);
  await splitTask(ctx, why, d.reply.payload.tasks, d.reply.reason);
}

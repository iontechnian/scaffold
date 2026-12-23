import { decide } from "../decisions/decide.js";
import { stuckCase, type StuckTrigger } from "../decisions/stuck.js";
import { releaseToTodo, splitTask } from "./oversized.js";
import { park } from "./park.js";
import { withoutTags } from "./stage-summaries.js";
import type { RunContext } from "./run-context.js";

/** Whether an earlier run of the task was handed back by the stuck point already. */
async function handedBackBefore(ctx: RunContext): Promise<boolean> {
  const runs = await ctx.deps.api.taskRuns(ctx.run.task.id);
  return runs.some((r) => r.id !== ctx.run.id && r.decisions.some((d) => d.point === "stuck" && d.decision === "hand_back"));
}

/**
 * The stuck point (runner.md §6, RUN-24): a run at the retry limit asks a decision agent, with what
 * failed in each try, before parking. `park` (or an invalid reply) parks with the agent's reason as
 * the question; `split` acts as the oversized-task point's does (`splitTask`); `hand_back` moves the
 * task back to To Do with a `decision` comment and ends the run `closed`, so the next claim starts a
 * fresh attempt on the same worktree and PR. A task handed back before isn't offered `hand_back`
 * again, so an environment that stays broken doesn't keep the runner retrying. A stop leaves the run as it was.
 */
export async function stuckOrPark(ctx: RunContext, why: string, trigger: StuckTrigger, short?: string): Promise<void> {
  const { api, log } = ctx.deps;
  const since = ctx.run.stages.at(-1)?.ended_at ?? null;
  const n = ctx.notes;
  // Asked first, so a task handed back before isn't offered hand_back again.
  const handedBack = await handedBackBefore(ctx);
  const d = await decide(ctx, stuckCase(ctx.task, ctx.run.stages, trigger, { checkOutput: n.checkOutput ?? null, findings: n.findings ?? null, handedBack }, ctx.run.pr, since));
  if (d.kind === "aborted") return;
  // The heading's short form (RUN-29) keeps the decision agent's reason; the last failure's detail goes under it.
  const parkWith = (said: string) => park(ctx, `${why}; ${said}`, { question: true, ...(short ? { short: `${short}; ${said}` } : {}) });
  if (d.kind === "park") return parkWith(`a decision agent ${d.invalid ? "couldn't decide" : "parked it"}: ${d.reason}`);
  const reply = d.reply;
  if (reply.decision === "split") return splitTask(ctx, why, reply.payload.tasks, reply.reason);
  // The reply schema doesn't offer hand_back once handed back; should one come anyway, it parks.
  if (reply.decision !== "hand_back" || handedBack) return parkWith(`a decision agent parked it: ${reply.reason}`);
  await api.addComment(
    ctx.ref,
    [
      `**The runner handed ${ctx.ref} back** (${ctx.label}): ${withoutTags(why)}. A decision agent found the failures aren't the task's own:`,
      "",
      reply.reason,
      "",
      `The task goes back to To Do for one more attempt${ctx.run.pr ? `, which builds on its PR ${ctx.run.pr}` : ""}; if that attempt gets stuck too, it isn't handed back again.`,
    ].join("\n"),
    "decision",
  );
  await releaseToTodo(ctx);
  await api.updateRun(ctx.run.id, { status: "closed", reason: `handed back: ${reply.reason}`.slice(0, 300) });
  ctx.deps.notes.drop(ctx.run.id);
  log.info(`${ctx.label}: handed back for another attempt`);
}

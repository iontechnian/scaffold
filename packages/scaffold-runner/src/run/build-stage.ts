import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { priorSessionUsage } from "../agents/session-usage.js";
import { BUILD_REPLY_SCHEMA, buildPrompt, buildReply } from "../prompts/build-prompt.js";
import { followUpPrompt } from "../prompts/follow-up-prompt.js";
import { noteChecklist } from "./checklist.js";
import type { RunContext } from "./run-context.js";
import { SUMMARY, stoppedSummary } from "./stage-summaries.js";
import { rethrowTransient } from "../scaffold/transient.js";

/** Where the build agent writes the PR body: under the state dir, outside the worktree. */
export function prBodyFile(ctx: RunContext): string {
  const dir = join(ctx.deps.config.stateDir, "tasks", ctx.ref);
  mkdirSync(dir, { recursive: true });
  return join(dir, "pr-body.md");
}

/** The task's briefing (RUN-8), or null; a failed fetch never blocks the build. */
async function briefing(ctx: RunContext): Promise<string | null> {
  if (!ctx.deps.config.briefing) return null;
  try {
    return (await ctx.deps.api.briefing(ctx.ref)).markdown;
  } catch (e) {
    ctx.deps.log.error(`${ctx.label}: briefing not fetched: ${(e as Error).message}`);
    await ctx.deps.api.addComment(ctx.ref, `The runner couldn't fetch the briefing for ${ctx.label}, so the build agent starts without it.`, "progress").catch(() => {});
    return null;
  }
}

/**
 * Why an `already_done` answer can't close the run (RUN-29): the run has a PR, or the worktree holds
 * changes or commits that aren't on main (an earlier attempt's, or the agent's own before a
 * restart). Null when nothing is unmerged.
 */
async function unmergedWork(ctx: RunContext): Promise<string | null> {
  if (ctx.run.pr) return `the run has a PR (${ctx.run.pr})`;
  const { repo } = ctx.deps;
  if ((await repo.uncommitted(ctx.ref)).length) return "the worktree has uncommitted changes";
  if ((await repo.diff(ctx.ref)).trim()) return "the branch has changes that aren't on main";
  return null;
}

/**
 * Build (runner.md §5): a new agent with the short prompt (D76 (5)) and the briefing, or, after a
 * restart cut it short, the same session resumed. The session id is stored on the run as soon as
 * the agent starts, so a restart resumes it. The summary says whether a briefing was passed, so
 * runs with and without can be compared (RUN-8).
 */
export async function buildStage(ctx: RunContext, resume: boolean): Promise<void> {
  const { api, agents, config, repo } = ctx.deps;
  const session = resume ? ctx.run.build_session_id : null;
  const stage = await ctx.startStage("build", { model: config.buildModel, ...(session ? { session_id: session } : {}) });
  try {
    const brief = session ? null : await briefing(ctx);
    const prompt = session
      ? followUpPrompt({ kind: "interrupted" }, ctx.worktree)
      : buildPrompt({ ref: ctx.ref, worktree: ctx.worktree, branch: await repo.branch(ctx.ref), description: ctx.task.description, bodyFile: prBodyFile(ctx), briefing: brief, earlier: ctx.run.attempt > 1 ? (ctx.run.pr ?? "the commits in its worktree, if any") : null, checklist: ctx.task.checklist?.length ?? 0 });
    let recorded: string | null = null;
    const result = await agents.run({
      prompt,
      model: config.buildModel,
      resume: session,
      priorUsage: session ? priorSessionUsage(ctx.run.stages, session) : null,
      schema: BUILD_REPLY_SCHEMA,
      onSession: async (id) => {
        if (id === session) return;
        await api.updateRun(ctx.run.id, { build_session_id: id });
        recorded = id;
        await stage.update({ session_id: id });
      },
    });
    // When recording it as the agent started failed, the follow-ups still need the session.
    if (result.sessionId && result.sessionId !== session && result.sessionId !== recorded) await api.updateRun(ctx.run.id, { build_session_id: result.sessionId });
    const extra = { usage: result.usage, ...(result.sessionId ? { session_id: result.sessionId } : {}), ...(result.model ? { model: result.model } : {}) };
    if (result.aborted || result.limit) return void (await stage.end("skipped", stoppedSummary(result), extra));
    const tag = session ? "resumed" : `briefing: ${brief ? "yes" : "no"}`;
    if (!result.ok) return await ctx.fail(stage, `${tag}; agent error: ${result.error}`, `The build agent stopped with an error: ${result.error}`, extra);
    const reply = buildReply(result.structured);
    if (reply.status === "blocked") return await ctx.fail(stage, `${tag}; blocked: ${reply.summary}`, `The build agent stopped: ${reply.summary}`, extra);
    // Nothing to build (RUN-29): the stage succeeded, and `nextStep` reads the prefix back to close the run (`already-done.ts`).
    if (reply.status === "already_done") {
      const held = await unmergedWork(ctx);
      if (!held) {
        ctx.note({ alreadyDone: reply.summary });
        return void (await stage.end("succeeded", `${tag}; ${SUMMARY.alreadyDone}: ${reply.summary}`, extra));
      }
      // Work that isn't on main yet would be dropped: build it as done, through the checks and the hand-off.
      ctx.deps.log.info(`${ctx.label}: the build answered already_done, but ${held}; carrying on as done`);
    }
    await noteChecklist(ctx, reply);
    await stage.end("succeeded", `${tag}; ${reply.summary}`, extra);
  } catch (e) {
    rethrowTransient(e);
    await ctx.fail(stage, `error: ${(e as Error).message}`);
  }
}

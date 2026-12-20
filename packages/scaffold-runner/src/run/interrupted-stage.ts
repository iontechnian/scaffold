import type { RunDTO, RunStageDTO } from "@scaffold/runner-core";
import { interruptedUsage, priorSessionUsage } from "../agents/session-usage.js";
import type { RunnerDeps } from "./run-context.js";
import { SUMMARY } from "./stage-summaries.js";

/**
 * Closes a stage the last runner process left running (killed, so its agent recorded nothing): marks
 * it `skipped`, which resumes it (D81 (6)), with what its agent spent until then: what the session's
 * transcript holds since the stage started, subagents included (RUN-23), so the run's usage and the budgets (D85) count it. A transcript that
 * can't be read closes the stage without usage, as before.
 */
export async function closeInterrupted(deps: RunnerDeps, run: RunDTO, stage: RunStageDTO): Promise<void> {
  const session = stage.session_id;
  const transcript = session
    ? await deps.agents.sessionUsage(session, stage.started_at).catch((e) => {
        deps.log.error(`run ${run.attempt}: session ${session}: transcript not read: ${(e as Error).message}`);
        return null;
      })
    : null;
  const usage = session && transcript ? interruptedUsage(priorSessionUsage(run.stages.filter((s) => s.id !== stage.id), session), transcript) : null;
  await deps.api.updateStage(run.id, stage.id, { status: "skipped", summary: SUMMARY.restart, ...(usage ? { usage } : {}) });
}

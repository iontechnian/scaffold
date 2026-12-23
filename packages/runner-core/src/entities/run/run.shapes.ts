import { z } from "zod";
import { RUN_ENDINGS, RUN_STATUSES } from "./run-status.js";

const task = z.string().trim().min(1).max(200).describe('The task: its ref (e.g. "WEB-12"), id (tsk_...) or task:// link.');
const pr = z.string().trim().min(1).max(500).describe("The pull request's URL, e.g. https://github.com/acme/web/pull/42.");
const buildSession = z.string().trim().min(1).max(200).describe("The build agent's session id, which follow-up builds resume.");

/** `POST /api/runners/:runner/runs`: the runner opens a run for a task it claimed (the runner is in the path). */
export const openRunShape = {
  task,
  pr: pr.nullable().optional(),
  build_session_id: buildSession.nullable().optional(),
};
export type OpenRunInput = z.infer<z.ZodObject<typeof openRunShape>>;

/** `PATCH /api/runs/:run`: the runner moves its run on, or records its PR or build session. */
export const updateRunShape = {
  status: z
    .enum(RUN_STATUSES)
    .optional()
    .describe("active (working), waiting (PR handed to the person, kept mergeable), or an ending: merged, closed (ended without a merge and with nothing for the person to fix: its PR closed unmerged, a split, a hand-back, the task moved, or no PR at all because there was nothing to build), parked (needs the person), failed. An ended run never changes; a new attempt is a new run."),
  pr: pr.nullable().optional().describe("The pull request's URL; null clears it."),
  build_session_id: buildSession.nullable().optional().describe("The build agent's session id; null clears it."),
  reason: z.string().trim().min(1).max(300).optional().describe("Why, for the activity entry (e.g. \"retry limit reached\"). Not stored on the run; with nothing else changed, nothing is logged."),
};
export type UpdateRunInput = z.infer<z.ZodObject<typeof updateRunShape>>;

/** `GET /api/runs?task=` and MCP `list_runs`: a task's runs. */
export const listRunsShape = { task };
export type ListRunsInput = z.infer<z.ZodObject<typeof listRunsShape>>;

/**
 * `POST /api/runs/:run/end` and `scaffold-admin run end`: an admin ends a run whose runner can't
 * (its token lost or revoked), decisions.md D80.
 */
export const endRunShape = {
  status: z
    .enum(RUN_ENDINGS)
    .optional()
    .describe("How it ended: parked (the default: needs the person), failed, closed (its PR closed unmerged; an admin can end a run as closed only when it has a PR) or merged (its PR merged)."),
  reason: z.string().trim().min(1).max(300).describe('Why an admin ends it rather than its runner, for the task\'s history (e.g. "runner sandbox-1\'s token was lost").'),
  stage_status: z
    .enum(["failed", "skipped"])
    .optional()
    .describe("How to end the run's stage that is still running, if one is: failed or skipped. Without it, a run with a running stage isn't ended (CONFLICT). Ignored when no stage runs."),
};
export type EndRunInput = z.infer<z.ZodObject<typeof endRunShape>>;

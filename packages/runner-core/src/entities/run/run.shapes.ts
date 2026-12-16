import { z } from "zod";
import { RUN_STATUSES } from "./run-status.js";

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
    .describe("active (working), waiting (PR handed to the person, kept mergeable), or an ending: merged, closed (closed unmerged), parked (needs the person), failed. An ended run never changes; a new attempt is a new run."),
  pr: pr.nullable().optional().describe("The pull request's URL; null clears it."),
  build_session_id: buildSession.nullable().optional().describe("The build agent's session id; null clears it."),
  reason: z.string().trim().min(1).max(300).optional().describe("Why, for the activity entry (e.g. \"retry limit reached\"). Not stored on the run; with nothing else changed, nothing is logged."),
};
export type UpdateRunInput = z.infer<z.ZodObject<typeof updateRunShape>>;

/** `GET /api/runs?task=` and MCP `list_runs`: a task's runs. */
export const listRunsShape = { task };
export type ListRunsInput = z.infer<z.ZodObject<typeof listRunsShape>>;

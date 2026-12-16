import { z } from "zod";
import { usageShape } from "../run/run-usage.shapes.js";
import { RUN_STAGE_STATUSES, RUN_STAGES } from "./run-stage-kind.js";

const session = z.string().trim().min(1).max(200).describe("The agent session that does the stage (none for the scripts' stages: prepare, check, hand-off).");
const model = z.string().trim().min(1).max(100).describe("The agent's model, e.g. claude-opus-4-5.");
const summary = z.string().trim().min(1).max(500).describe('A short note on how it went, e.g. "CI red: 2 failing tests" or "3 findings".');

/** `POST /api/runs/:run/stages`: the runner starts a stage (or records one that is already over). */
export const startRunStageShape = {
  stage: z.enum(RUN_STAGES).describe("Which stage: prepare, build, check, review, follow-up or hand-off. Stages may repeat (check, review and follow-up until the gates pass)."),
  status: z.enum(RUN_STAGE_STATUSES).optional().describe("running (the default) while it goes on; succeeded, failed or skipped to record a stage that is already over."),
  session_id: session.nullable().optional(),
  model: model.nullable().optional(),
  summary: summary.nullable().optional(),
  usage: usageShape.optional(),
};
export type StartRunStageInput = z.infer<z.ZodObject<typeof startRunStageShape>>;

/** `PATCH /api/runs/:run/stages/:stage`: the runner records a stage's progress, usage or end. */
export const updateRunStageShape = {
  status: z.enum(RUN_STAGE_STATUSES).optional().describe("How it ended: succeeded, failed or skipped. An ended stage doesn't change status again."),
  session_id: session.nullable().optional(),
  model: model.nullable().optional(),
  summary: summary.nullable().optional(),
  usage: usageShape.optional(),
};
export type UpdateRunStageInput = z.infer<z.ZodObject<typeof updateRunStageShape>>;

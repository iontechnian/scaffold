import { z } from "zod";
import { usageShape } from "../run/run-usage.shapes.js";
import { DECISION_POINT_NAMES, DECISION_POINTS_TEXT } from "./decision-points.js";

/** `POST /api/runs/:run/decisions`: the runner records a decision agent's reply (RUN-6, docs/suite/runner.md §6). */
export const recordRunDecisionShape = {
  point: z.enum(DECISION_POINT_NAMES).describe(`The decision point, each with the decisions it accepts: ${DECISION_POINTS_TEXT}.`),
  decision: z.string().trim().min(1).max(50).describe("The agent's decision, one of the point's (see point), or `stopped` when the runner stopped the agent before it answered (its usage still counts)."),
  reason: z.string().trim().min(1).max(4000).describe("The agent's reason, as it gave it."),
  payload: z.unknown().optional().describe("What the decision needs, as JSON: the tasks to create for split, the new task for defer. Omitted or null when none."),
  session_id: z.string().trim().min(1).max(200).nullable().optional().describe("The decision agent's session id."),
  model: z.string().trim().min(1).max(100).nullable().optional().describe("The decision agent's model."),
  usage: usageShape.optional(),
};
export type RecordRunDecisionInput = z.infer<z.ZodObject<typeof recordRunDecisionShape>>;

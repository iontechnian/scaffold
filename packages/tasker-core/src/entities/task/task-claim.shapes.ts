import { z } from "zod";
import { taskRef } from "@scaffold/platform-core";
import { taskResponseDetails } from "./task.shapes.js";

export const claimTaskShape = {
  task: taskRef.optional().describe("Specific task to claim. Omit to claim the best ready task matching the filters."),
  space: z.string().optional(),
  list: z.string().optional(),
  folder: z.string().optional().describe('Only claim from lists in this folder: id, name (with `space`) or "KEY/Folder name".'),
  tags: z.array(z.string()).optional(),
  lease_minutes: z.number().int().min(1).max(24 * 60).optional().describe("How long the claim lasts before others may take over (default 60). Claim again to renew."),
  force: z.boolean().optional().describe("Claim even if the task is blocked or leased by someone else."),
};

export const releaseTaskShape = {
  task: taskRef,
  status: z.string().optional().describe("Optionally move it, e.g. \"review\" for a hand-off or \"todo\" to give it back."),
  comment: z.string().optional().describe("Hand-off note for whoever picks it up next."),
  unassign: z.boolean().optional().describe("Also remove yourself from the assignees."),
};

/**
 * claim_task's version of `taskResponseShape`: its compact form keeps the description, since an
 * agent claiming a task needs it to start. Agent-facing only, like `taskResponseShape`.
 */
export const claimResponseShape = {
  detail: z
    .enum(taskResponseDetails)
    .default("compact")
    .describe('"compact" (default): ref, id, title, status, assignees, parent_ref, updated_at, version, lease, the description and, when the task has a checklist, checklist: { done, total, open: [{ index, text }] } (index is what edit_checklist takes; null fields are omitted). "full": the whole task as get_task returns it, with comments and recent activity. Call get_task when you need the comments (e.g. review feedback) without claiming again.'),
};

export type ClaimTaskInput = z.infer<z.ZodObject<typeof claimTaskShape>>;
export type ReleaseTaskInput = z.infer<z.ZodObject<typeof releaseTaskShape>>;

import { z } from "zod";
import { taskRef } from "../../shared/zod-primitives.js";

const checklistItemRef = z
  .union([z.number().int().min(1), z.string().min(1)])
  .describe('A checklist item: its 1-based index as shown in get_task (e.g. 2), its exact text, or its id "chk_...".');

export const editChecklistShape = {
  task: taskRef,
  add: z.array(z.string().min(1).max(500)).max(100).optional().describe("New items, appended to the end in this order."),
  check: z.array(checklistItemRef).optional().describe("Items to tick."),
  uncheck: z.array(checklistItemRef).optional().describe("Items to untick."),
  remove: z.array(checklistItemRef).optional().describe("Items to delete."),
  rename: z
    .array(z.object({ item: checklistItemRef, text: z.string().min(1).max(500).describe("The new text.") }))
    .optional()
    .describe("Change the text of existing items."),
  move: z
    .array(z.object({ item: checklistItemRef, position: z.number().int().min(1).describe("1-based target position.") }))
    .optional()
    .describe("Reorder items."),
};

export type EditChecklistInput = z.infer<z.ZodObject<typeof editChecklistShape>>;

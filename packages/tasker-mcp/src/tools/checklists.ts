import { actingAsShape, editChecklistShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerChecklistTools({ server, run }: McpContext) {
  server.registerTool(
    "edit_checklist",
    {
      title: "Edit a task's checklist",
      description:
        "Add, tick, untick, rename, reorder or remove checklist items on a task, all in one call. Refer to items by their 1-based index from get_task (easiest), their exact text, or their id. Indexes refer to the checklist as it was before this call. Returns the updated checklist with done/total.",
      inputSchema: { ...editChecklistShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.checklists.editChecklist(a)),
  );
}

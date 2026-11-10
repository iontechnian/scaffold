import type { ChecklistItemDTO } from "@scaffold/tasker-core";
import { enc, req } from "./client";
import type { EditChecklistOps } from "./types";

// Checklists (TASKER-13)
export const checklistApi = {
  editChecklist: (ref: string, ops: EditChecklistOps) =>
    req<{ task: string; done: number; total: number; checklist: ChecklistItemDTO[] }>("POST", `/api/tasks/${enc(ref)}/checklist`, ops),
};

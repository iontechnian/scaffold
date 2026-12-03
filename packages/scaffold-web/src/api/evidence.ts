import type { AddEvidenceInput, EvidenceDTO, UpdateEvidenceInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Evidence (TASKER-37). get_task (`api.getTask`) already carries current records as `evidence` and
// the rest as one-line `evidence_history`; `listEvidence` reads every record in full.
export const evidenceApi = {
  listEvidence: (ref: string) => req<EvidenceDTO[]>("GET", `/api/tasks/${enc(ref)}/evidence`),
  addEvidence: (ref: string, input: Omit<AddEvidenceInput, "task">) => req<EvidenceDTO>("POST", `/api/tasks/${enc(ref)}/evidence`, input),
  updateEvidence: (id: string, input: Omit<UpdateEvidenceInput, "evidence">) => req<EvidenceDTO>("PATCH", `/api/evidence/${enc(id)}`, input),
  withdrawEvidence: (id: string, reason: string) => req<EvidenceDTO>("POST", `/api/evidence/${enc(id)}/withdraw`, { reason }),
};

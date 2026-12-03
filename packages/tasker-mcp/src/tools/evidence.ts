import { actingAsShape, addEvidenceShape, updateEvidenceShape, withdrawEvidenceShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

// Evidence (TASKER-37, docs/suite/evidence.md §4): structured proof of work on a task.
export function registerEvidenceTools({ server, run }: McpContext) {
  server.registerTool(
    "add_evidence",
    {
      title: "Add evidence to a task",
      description:
        "Record proof that a change works, in one call: a title, an optional summary and sections in reading order: before_after (screenshots or videos of before and after), images, test_run (command, passed, summary, output; only the last 64 KB of output is kept), note (markdown) and link (a PR, task, doc or file). Upload screenshots first with request_upload (or upload_file) and pass the returned asset://ast_... links; pending uploads are fine, so the upload commands can run before or after this call. Add one record per thing being proven. After review feedback, add a new record with supersedes: <old id>, which keeps the old one as history. get_task shows current records under `evidence`.",
      inputSchema: { ...addEvidenceShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.evidence.addEvidence(a)),
  );

  server.registerTool(
    "update_evidence",
    {
      title: "Edit an evidence record",
      description:
        "Change the title, summary or sections (sections replaces them all) of a current evidence record you added, while its task is open. Pass expected_version (the record's `version`) to avoid overwriting a concurrent edit. To replace someone else's record, use add_evidence with supersedes instead.",
      inputSchema: { ...updateEvidenceShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.evidence.updateEvidence(a)),
  );

  server.registerTool(
    "withdraw_evidence",
    {
      title: "Withdraw an evidence record",
      description:
        "Mark a current evidence record as no longer holding, with a reason (its author or a human). It moves to get_task's `evidence_history`. To replace it with corrected proof, prefer add_evidence with supersedes.",
      inputSchema: { ...withdrawEvidenceShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.evidence.withdrawEvidence(a)),
  );
}

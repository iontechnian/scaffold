import type { TaskDetailEnricher, TaskSummaryEnricher } from "../task/task-extensions.js";
import type { TaskSummary } from "../task/task.dto.js";
import { refOf } from "../task/task-row.js";
import type { EvidenceRepository } from "./evidence.repository.js";
import type { EvidenceViews } from "./evidence-views.js";

/** Task summaries get `evidence_count` (current records) when the task has any. */
export class EvidenceSummary implements TaskSummaryEnricher {
  constructor(private readonly evidence: EvidenceRepository) {}

  summaries: TaskSummaryEnricher["summaries"] = async (db, taskIds) => {
    const out = new Map<string, Partial<TaskSummary>>();
    for (const [id, n] of await this.evidence.currentCounts(db, taskIds)) out.set(id, { evidence_count: n });
    return out;
  };
}

/** get_task lists current records in full as `evidence`, superseded and withdrawn ones as one line each in `evidence_history`. */
export class EvidenceDetail implements TaskDetailEnricher {
  constructor(
    private readonly evidence: EvidenceRepository,
    private readonly views: EvidenceViews,
  ) {}

  detail: TaskDetailEnricher["detail"] = async (db, row) => {
    const all = await this.evidence.forTask(db, row.id);
    const current = all.filter((r) => r.status === "current");
    const earlier = all.filter((r) => r.status !== "current");
    return { evidence: await this.views.full(db, refOf(row), current, all), evidence_history: await this.views.lines(db, earlier, all) };
  };
}

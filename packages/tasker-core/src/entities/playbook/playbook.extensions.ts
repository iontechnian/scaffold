import type { TaskDetailEnricher } from "../task/task-extensions.js";
import type { PlaybookRepository } from "./playbook.repository.js";
import type { ProcessSettingRepository } from "./process-setting.repository.js";

/** Adds the space's customised process to get_task (`process`): its review conventions and, when on, the evidence gate. */
export class ReviewProcessDetail implements TaskDetailEnricher {
  constructor(
    private readonly playbooks: PlaybookRepository,
    private readonly settings: ProcessSettingRepository,
  ) {}

  detail: TaskDetailEnricher["detail"] = async (db, row) => {
    const { process } = await this.playbooks.customReviewProcess(db, row.space_id);
    const gate = (await this.settings.effective(db, "evidence_required_for_review", row.space_id)).value;
    if (!process && !gate) return {};
    return { process: { ...process, ...(gate ? { evidence_required_for_review: true as const } : {}) } };
  };
}

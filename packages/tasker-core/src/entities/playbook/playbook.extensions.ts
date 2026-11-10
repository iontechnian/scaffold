import type { TaskDetailEnricher } from "../task/task-extensions.js";
import type { PlaybookRepository } from "./playbook.repository.js";

/** Adds the space's customised review conventions to get_task (`process`). */
export class ReviewProcessDetail implements TaskDetailEnricher {
  constructor(private readonly playbooks: PlaybookRepository) {}

  detail: TaskDetailEnricher["detail"] = (db, row) => this.playbooks.customReviewProcess(db, row.space_id);
}

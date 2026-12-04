import type { StatusRepository } from "../status/status.repository.js";
import type { TaskDetailEnricher } from "../task/task-extensions.js";
import type { PlaybookRepository } from "./playbook.repository.js";
import type { ProcessSettingRepository } from "./process-setting.repository.js";
import { PROCESS_SETTING_NAMES } from "./process-settings.js";
import { type ProcessSettingValues, spaceProcessSettings } from "./process-view.js";

/**
 * Adds the space's customised process to get_task (`process`): its review conventions and the
 * process settings someone set (at the space or instance level), with the value that applies, as
 * get_overview shows them (`spaceProcessSettings`). All settings are read in one query, plus one
 * for the space's statuses when new_tasks_start_in_backlog is set (it shows only with a backlog status).
 */
export class ReviewProcessDetail implements TaskDetailEnricher {
  constructor(
    private readonly playbooks: PlaybookRepository,
    private readonly settings: ProcessSettingRepository,
    private readonly statuses: StatusRepository,
  ) {}

  detail: TaskDetailEnricher["detail"] = async (db, row) => {
    const { process } = await this.playbooks.customReviewProcess(db, row.space_id);
    const all = await this.settings.effectiveAll(db, row.space_id);
    let set: ProcessSettingValues = {};
    for (const name of PROCESS_SETTING_NAMES) if (all[name].source !== "default") set[name] = all[name].value;
    if ("new_tasks_start_in_backlog" in set) {
      const statuses = await this.statuses.forSpace(db, row.space_id);
      set = spaceProcessSettings(set, statuses.some((s) => s.category === "backlog"));
    }
    if (!process && Object.keys(set).length === 0) return {};
    return { process: { ...process, ...set } };
  };
}

import type { ProcessSettingDefinition } from "./process-setting-definition.js";

/**
 * Tasker's own process settings: the switchable half of a team's process, next to the playbooks'
 * text. One entry per setting. Other modules' settings arrive as `TaskerNeeds.processSettings`, and
 * `ProcessSettingRegistry` holds both.
 */
export const TASKER_PROCESS_SETTINGS = [
  {
    name: "evidence_required_for_review",
    default: false,
    description: "Moving a task to a review-category status needs at least one current evidence record whose uploads are all finished (add_evidence). Only humans can override it.",
  },
  {
    name: "new_tasks_start_in_backlog",
    default: false,
    description: "Tasks created without a status start in the space's first backlog status instead of its first todo status. An explicit status is always kept. Spaces without a backlog status are unaffected.",
  },
] as const satisfies readonly ProcessSettingDefinition[];

/** The names of Tasker's own settings, which its code reads by name. */
export type TaskerProcessSettingName = (typeof TASKER_PROCESS_SETTINGS)[number]["name"];

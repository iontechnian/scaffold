/**
 * The switchable half of a team's process, next to the playbooks' text: each setting resolves like
 * a playbook (space override, then instance override, then the default below). One entry per setting.
 */
export const PROCESS_SETTINGS = {
  evidence_required_for_review: {
    default: false,
    description: "Moving a task to a review-category status needs at least one current evidence record whose uploads are all finished (add_evidence). Only humans can override it.",
  },
  new_tasks_start_in_backlog: {
    default: false,
    description: "Tasks created without a status start in the space's first backlog status instead of its first todo status. An explicit status is always kept. Spaces without a backlog status are unaffected.",
  },
} as const;

export type ProcessSettingName = keyof typeof PROCESS_SETTINGS;
export const PROCESS_SETTING_NAMES = Object.keys(PROCESS_SETTINGS) as ProcessSettingName[];

import type { ProcessSettingName } from "./process-settings.js";

/** Process settings as `process` shows them: a setting appears when someone set it, false included. */
export type ProcessSettingValues = Partial<Record<ProcessSettingName, boolean>>;

/**
 * The one rule get_overview's and get_task's `process` share for what a space shows: the settings
 * someone set, with their values, except `new_tasks_start_in_backlog` in a space without a
 * backlog-category status, where it has no effect.
 */
export function spaceProcessSettings(values: ProcessSettingValues, hasBacklogStatus: boolean): ProcessSettingValues {
  if (hasBacklogStatus || !("new_tasks_start_in_backlog" in values)) return values;
  const { new_tasks_start_in_backlog: _ignored, ...rest } = values;
  return rest;
}

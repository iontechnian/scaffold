/**
 * One process setting (decisions.md D46): a switch on a team's process, resolved like a playbook
 * (space value, then instance value, then `default`). Tasker defines its own in `process-settings.ts`;
 * other modules pass theirs in as `TaskerNeeds.processSettings` (GitHub's PR automation, D67), and
 * both resolve, show and are set alike through the `ProcessSettingRegistry`.
 */
export interface ProcessSettingDefinition {
  /** snake_case, unique across modules, e.g. `evidence_required_for_review`. */
  readonly name: string;
  readonly default: boolean;
  /** What it does, for agents (get_process_settings, Space settings' fallback text). */
  readonly description: string;
}

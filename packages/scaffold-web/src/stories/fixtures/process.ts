// Story fixtures: a space's process settings and playbooks, as GET /api/spaces/:key/process and GET /api/playbooks return them.
import type { PlaybookDTO, PlaybooksDTO, ProcessSettingDTO, ProcessSettingsDTO } from "../../api";

export function processSetting(patch: Partial<ProcessSettingDTO> & Pick<ProcessSettingDTO, "name">): ProcessSettingDTO {
  return { value: false, source: "default", description: "", updated_by: null, updated_at: null, ...patch };
}

/** WEB's settings: the evidence gate set for the space, PR automation inherited from the instance, the rest at their defaults. */
export function processSettings(patch: Partial<ProcessSettingsDTO> = {}): ProcessSettingsDTO {
  return {
    space: "WEB",
    settings: [
      processSetting({ name: "evidence_required_for_review", value: true, source: "space", updated_by: "sam", updated_at: "2026-12-03T10:00:00.000Z" }),
      processSetting({ name: "new_tasks_start_in_backlog" }),
      processSetting({ name: "pr_opened_moves_to_review", value: true, source: "instance", updated_by: "sam", updated_at: "2026-12-01T10:00:00.000Z" }),
      processSetting({ name: "pr_merged_moves_to_done", value: true, source: "instance", updated_by: "sam", updated_at: "2026-12-01T10:00:00.000Z" }),
      processSetting({ name: "runner_merges_prs" }),
    ],
    ...patch,
  };
}

export function playbook(patch: Partial<PlaybookDTO> & Pick<PlaybookDTO, "name" | "title">): PlaybookDTO {
  return { description: "", space: null, source: "builtin", body: "", updated_by: null, updated_at: null, ...patch };
}

/** WEB's playbooks: planning overridden for the space, review still the built-in one. */
export function playbooks(patch: Partial<PlaybooksDTO> = {}): PlaybooksDTO {
  return {
    space: "WEB",
    playbooks: [
      playbook({
        name: "planning",
        title: "Planning",
        description: "How plan_goal breaks a goal into tasks.",
        space: "WEB",
        source: "space",
        body: "- One task per pull request.\n- Every UI task names the stories it adds.",
        updated_by: "sam",
        updated_at: "2026-12-04T15:00:00.000Z",
      }),
      playbook({ name: "review", title: "Review", description: "What review_task checks.", body: "- Tests cover the change.\n- The PR body says how it was checked." }),
    ],
    ...patch,
  };
}

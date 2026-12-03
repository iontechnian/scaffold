import type { PlaybookDTO, PlaybookHistoryDTO, PlaybooksDTO } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Playbooks per space (TASKER-22): the process text of the plan_goal and review_task prompts, edited in Space settings. Writes are admin-only.
export const playbookApi = {
  playbooks: (space: string) => req<PlaybooksDTO>("GET", `/api/playbooks?space=${enc(space)}`),
  playbookHistory: (name: string, space: string, limit: number) => req<PlaybookHistoryDTO>("GET", `/api/playbooks/${enc(name)}/history?space=${enc(space)}&limit=${limit}`),
  setPlaybook: (name: string, space: string, body: string) => req<PlaybookDTO>("PUT", `/api/playbooks/${enc(name)}`, { space, body }),
  /** Removes the space's override, so the instance-wide text (or the built-in default) applies again. */
  resetPlaybook: (name: string, space: string) => req<PlaybookDTO>("DELETE", `/api/playbooks/${enc(name)}?space=${enc(space)}`),
};

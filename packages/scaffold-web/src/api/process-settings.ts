import type { ProcessSettingsDTO } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Process settings per space (TASKER-38): switches such as evidence_required_for_review, shown in Space settings.
export const processSettingApi = {
  processSettings: (space: string) => req<ProcessSettingsDTO>("GET", `/api/spaces/${enc(space)}/process`),
  /** null removes the space's own value, so the instance-wide value (or the default) applies. */
  setProcessSetting: (space: string, name: string, value: boolean | null) => req<ProcessSettingsDTO>("PUT", `/api/spaces/${enc(space)}/process`, { name, value }),
};

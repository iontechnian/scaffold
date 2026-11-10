import type { ActivityDTO } from "@scaffold/tasker-core";
import { req } from "./client";

export const activityApi = {
  activity: (params: { since?: string; task?: string; space?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    return req<{ entries: ActivityDTO[]; cursor: string | null }>("GET", `/api/activity?${qs}`);
  },
};

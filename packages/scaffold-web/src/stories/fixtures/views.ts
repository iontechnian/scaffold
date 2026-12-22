// Story fixtures: saved views (TASKER-6), as GET /api/views lists them.
import type { ViewDTO } from "../../api";

export function view(patch: Partial<ViewDTO> & Pick<ViewDTO, "name">): ViewDTO {
  return {
    id: `viw_${patch.name.toLowerCase().replace(/\s+/g, "_")}`,
    space: "WEB",
    filters: { space: "WEB", status: ["review"] },
    position: 0,
    created_by: "sam",
    created_at: "2026-12-02T09:00:00.000Z",
    updated_at: "2026-12-02T09:00:00.000Z",
    ...patch,
  };
}

export const needsReview = view({ name: "Needs review" });

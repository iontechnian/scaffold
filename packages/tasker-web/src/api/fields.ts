import type { CreateFieldInput, FieldDTO, UpdateFieldInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Custom field definitions (TASKER-14), managed from space settings (TASKER-25). Values live on tasks (taskApi).
export const fieldApi = {
  listFields: (space: string, includeArchived = false) => req<FieldDTO[]>("GET", `/api/spaces/${enc(space)}/fields${includeArchived ? "?include_archived=true" : ""}`),
  createField: (space: string, input: Omit<CreateFieldInput, "space">) => req<FieldDTO>("POST", `/api/spaces/${enc(space)}/fields`, input),
  updateField: (space: string, field: string, patch: Omit<UpdateFieldInput, "space" | "field">) =>
    req<FieldDTO>("PATCH", `/api/spaces/${enc(space)}/fields/${enc(field)}`, patch),
};

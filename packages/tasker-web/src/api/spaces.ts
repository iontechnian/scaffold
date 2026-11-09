import type { SpaceDTO, UpdateSpaceInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

export const spaceApi = {
  createSpace: (input: { name: string; key?: string; description?: string }) => req<SpaceDTO>("POST", "/api/spaces", input),
  // Space settings (TASKER-5)
  spaces: (includeArchived = false) => req<SpaceDTO[]>("GET", `/api/spaces${includeArchived ? "?include_archived=true" : ""}`),
  space: (space: string) => req<SpaceDTO>("GET", `/api/spaces/${enc(space)}`),
  updateSpace: (space: string, patch: Omit<UpdateSpaceInput, "space">) => req<SpaceDTO>("PATCH", `/api/spaces/${enc(space)}`, patch),
};

import type { CreateFolderInput, FolderDTO, UpdateFolderInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Folders (TASKER-15): an optional group of lists within a space. Lists move with listApi.updateList.
export const folderApi = {
  /** The space's open folders, or with `archived` only its archived ones (TASKER-44). */
  folders: (space: string, archived = false) => req<FolderDTO[]>("GET", `/api/spaces/${enc(space)}/folders${archived ? "?archived=true" : ""}`),
  createFolder: (space: string, input: Omit<CreateFolderInput, "space">) => req<FolderDTO>("POST", `/api/spaces/${enc(space)}/folders`, input),
  updateFolder: (space: string, folder: string, patch: Omit<UpdateFolderInput, "space" | "folder">) =>
    req<FolderDTO>("PATCH", `/api/spaces/${enc(space)}/folders/${enc(folder)}`, patch),
};

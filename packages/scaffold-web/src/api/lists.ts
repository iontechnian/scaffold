import type { ListDTO, UpdateListInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

export const listApi = {
  /** The space's open lists, or with `archived` only its archived ones (TASKER-44). */
  lists: (space: string, archived = false) => req<ListDTO[]>("GET", `/api/spaces/${enc(space)}/lists${archived ? "?archived=true" : ""}`),
  createList: (input: { space: string; name: string; description?: string; folder?: string; milestone?: boolean; due_at?: string }) => req<ListDTO>("POST", "/api/lists", input),
  /** Rename, move into a folder (`folder`) or out of one (`folder: null`), archive (TASKER-15); make it a milestone or a plain list, set its due date (SCAFF-3). */
  updateList: (list: string, patch: Omit<UpdateListInput, "list">) => req<ListDTO>("PATCH", `/api/lists/${enc(list)}`, patch),
};

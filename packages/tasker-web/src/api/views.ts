import type { CreateViewInput, UpdateViewInput, ViewDTO } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Saved views (TASKER-6)
export const viewApi = {
  views: () => req<ViewDTO[]>("GET", "/api/views"),
  createView: (input: CreateViewInput) => req<ViewDTO>("POST", "/api/views", input),
  updateView: (id: string, patch: Omit<UpdateViewInput, "view">) => req<ViewDTO>("PATCH", `/api/views/${enc(id)}`, patch),
  deleteView: (id: string) => req<{ deleted: ViewDTO }>("DELETE", `/api/views/${enc(id)}`),
};

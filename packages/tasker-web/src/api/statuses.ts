import type { CreateStatusInput, SpaceDTO, UpdateStatusInput } from "@scaffold/tasker-core";
import { enc, req } from "./client";

// Space settings (TASKER-5)
export const statusApi = {
  createStatus: (space: string, input: Omit<CreateStatusInput, "space">) => req<SpaceDTO>("POST", `/api/spaces/${enc(space)}/statuses`, input),
  updateStatus: (space: string, status: string, patch: Omit<UpdateStatusInput, "space" | "status">) =>
    req<SpaceDTO>("PATCH", `/api/spaces/${enc(space)}/statuses/${enc(status)}`, patch),
  reorderStatuses: (space: string, order: string[]) => req<SpaceDTO>("PUT", `/api/spaces/${enc(space)}/statuses/order`, { order }),
  deleteStatus: (space: string, status: string, move_to?: string) =>
    req<SpaceDTO>("DELETE", `/api/spaces/${enc(space)}/statuses/${enc(status)}`, move_to ? { move_to } : {}),
};

import type { ListDTO } from "@scaffold/tasker-core";
import { req } from "./client";

export const listApi = {
  createList: (input: { space: string; name: string; description?: string }) => req<ListDTO>("POST", "/api/lists", input),
};

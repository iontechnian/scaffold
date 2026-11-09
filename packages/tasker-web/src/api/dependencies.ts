import type { TaskDetail } from "@scaffold/tasker-core";
import { enc, req } from "./client";

export const dependencyApi = {
  setDependency: (ref: string, depends_on: string, remove = false) =>
    req<TaskDetail>("POST", `/api/tasks/${enc(ref)}/dependencies`, { depends_on, remove }),
};

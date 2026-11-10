import { activityApi } from "./activity";
import { checklistApi } from "./checklists";
import { commentApi } from "./comments";
import { dependencyApi } from "./dependencies";
import { fieldApi } from "./fields";
import { listApi } from "./lists";
import { overviewApi } from "./overview";
import { spaceApi } from "./spaces";
import { statusApi } from "./statuses";
import { taskApi } from "./tasks";
import { viewApi } from "./views";

export { ApiError, AuthRequired, session } from "./client";
export type * from "./types";

/** The REST client: one module per entity, combined here (one line each). */
export const api = {
  ...overviewApi,
  ...taskApi,
  ...commentApi,
  ...dependencyApi,
  ...activityApi,
  ...spaceApi,
  ...statusApi,
  ...listApi,
  ...viewApi,
  ...checklistApi,
  ...fieldApi,
};

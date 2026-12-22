import { req } from "./client";
import type { Overview } from "./types";

export const overviewApi = {
  overview: () => req<Overview>("GET", "/api/overview"),
};

import { req } from "./client";
import type { Overview } from "./types";

export const overviewApi = {
  overview: () => req<Overview>("GET", "/api/overview"),
  /** Validates a token without storing it. */
  signIn: (token: string) => req<Overview>("GET", "/api/overview", undefined, token),
};

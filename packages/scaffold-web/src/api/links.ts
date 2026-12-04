import type { LinkDescription } from "@scaffold/platform-core";
import { req } from "./client";

export const linkApi = {
  /** What each link points at (exists, kind, title), keyed by the URI as given; a bad link or unknown scheme is a 400. */
  describeLinks: (uris: readonly string[]) =>
    req<Record<string, LinkDescription>>("GET", `/api/links?${uris.map((u) => `uri=${encodeURIComponent(u)}`).join("&")}`),
};

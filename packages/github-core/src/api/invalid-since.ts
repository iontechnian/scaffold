import { invalid, type ScaffoldError } from "@scaffold/platform-core";

/** A `since` that isn't a time: refused before GitHub is called, so a plain validation error, not a `GitHubApiError`. */
export function invalidSince(since: string): ScaffoldError {
  return invalid(`"${since}" is not a time.`, "Pass since as an ISO-8601 time, such as 2026-12-01T12:00:00Z.");
}

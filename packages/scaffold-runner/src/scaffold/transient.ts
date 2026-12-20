import { ScaffoldApiError } from "./scaffold-api.js";

/**
 * Whether an error means scaffold couldn't be reached or answered with a server error (network
 * failure, 5xx, 429): the run is left as it is and the next poll retries. A 4xx is the runner's
 * problem (a task gone, a gate refusing) and counts like any other error.
 */
export function isTransient(e: unknown): boolean {
  if (e instanceof ScaffoldApiError) return e.status >= 500 || e.status === 429;
  return isUnreachable(e);
}

/** Whether scaffold couldn't be reached at all: `fetch`'s `TypeError` (refused, DNS, reset), not an answer with a status. */
export function isUnreachable(e: unknown): boolean {
  return e instanceof TypeError && /fetch/i.test(e.message);
}

/** Rethrows a transient scaffold error, so a stage's catch-all doesn't park a run for a blip. */
export function rethrowTransient(e: unknown): void {
  if (isTransient(e)) throw e;
}

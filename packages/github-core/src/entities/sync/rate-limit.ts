import { GitHubApiError } from "../../api/github-api-error.js";
import type { RateLimit } from "../../api/github-api.types.js";

/** Points kept in reserve: below this, sync stops until the window resets (github.md §6). */
export const RATE_LIMIT_RESERVE = 100;
/** How long to wait when GitHub says the budget is low but not when it resets. */
const UNKNOWN_RESET_MS = 60 * 60_000;

/** A pass stopped by the rate limit: `until` is when the repo may be synced again. */
export class RateLimitReached extends Error {
  constructor(
    readonly until: string,
    message: string,
  ) {
    super(message);
    this.name = "RateLimitReached";
  }
}

/** When a result's rate limit leaves less than the reserve: the window's reset, or an hour from `now` if GitHub gave none. Null while there is enough. */
export function belowReserve(rate: RateLimit | null, now: string): string | null {
  if (!rate || rate.remaining === null || rate.remaining >= RATE_LIMIT_RESERVE) return null;
  return rate.reset_at ?? new Date(Date.parse(now) + UNKNOWN_RESET_MS).toISOString();
}

/**
 * The rate limit an error means, if it is one: GitHub's own (403/429 with `retry-after`, nothing
 * remaining, GraphQL's `RATE_LIMITED`, all `rate_limited` from the client) or a page that reached the
 * reserve (`RateLimitReached`). Null for any other failure.
 */
export function rateLimitOf(err: unknown, now: string): RateLimitReached | null {
  if (err instanceof RateLimitReached) return err;
  if (err instanceof GitHubApiError && err.reason === "rate_limited") {
    const until = err.retryAt ?? err.rateLimit?.reset_at ?? new Date(Date.parse(now) + UNKNOWN_RESET_MS).toISOString();
    return new RateLimitReached(until, `GitHub's rate limit was reached; syncing again after ${until}.`);
  }
  return null;
}

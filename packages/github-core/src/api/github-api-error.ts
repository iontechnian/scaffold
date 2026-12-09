import { ScaffoldError, type ScaffoldErrorCode } from "@scaffold/platform-core";
import type { RateLimit } from "./github-api.types.js";

/**
 * Why a GitHub call failed, as the module's services need to tell them apart:
 * - `unauthorized`: the token was refused (401: wrong, revoked or expired).
 * - `forbidden`: the token works but may not do this (403 without a rate limit: missing permission or repo access).
 * - `not_found`: no such repository or pull request, or one the token can't see.
 * - `rate_limited`: the budget is spent (403/429 with `retry-after` or nothing remaining, or GraphQL's `RATE_LIMITED`).
 * - `invalid`: GitHub refused the request itself (422, a GraphQL error).
 * - `unavailable`: GitHub couldn't be reached or answered with a server error.
 */
export type GitHubFailure = "unauthorized" | "forbidden" | "not_found" | "rate_limited" | "invalid" | "unavailable";

const CODES: Record<GitHubFailure, ScaffoldErrorCode> = {
  unauthorized: "VALIDATION",
  forbidden: "VALIDATION",
  not_found: "NOT_FOUND",
  rate_limited: "BLOCKED",
  invalid: "VALIDATION",
  unavailable: "BLOCKED",
};

const HINTS: Record<GitHubFailure, string> = {
  unauthorized: "GitHub refused the token: it may be wrong, revoked or expired. Create a new one and reconnect GitHub.",
  forbidden:
    "The token can't do this: give it read access to the repository (Metadata, Pull requests, Commit statuses and Contents: read), or use a token of the repository's owner.",
  not_found: "Check the owner, repository name and number, and that the token has access to the repository (GitHub answers 404 for a private repo it can't see).",
  rate_limited: "GitHub's rate limit for this token is spent; try again after the time given (retry_at).",
  invalid: "GitHub refused the request; check the values given.",
  unavailable: "GitHub couldn't be reached or failed; try again in a few minutes.",
};

/**
 * A failed GitHub call (decisions.md D68). A `ScaffoldError`, so one that reaches an adapter gets a
 * status and a hint, with the `reason` services branch on and, for a rate limit, `retry_at`. The
 * message is GitHub's own message re-worded; it never carries the token or request headers.
 */
export class GitHubApiError extends ScaffoldError {
  constructor(
    public readonly reason: GitHubFailure,
    message: string,
    /** The HTTP status, or null for a network failure or a GraphQL error on a 200. */
    public readonly status: number | null = null,
    /** When a rate-limited call may be retried. */
    public readonly retryAt: string | null = null,
    public readonly rateLimit: RateLimit | null = null,
  ) {
    super(CODES[reason], message, HINTS[reason], retryAt ? { reason, retry_at: retryAt } : { reason });
    this.name = "GitHubApiError";
  }
}

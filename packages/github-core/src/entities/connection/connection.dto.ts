import type { RepoSyncStatusDTO } from "../sync/repo-sync.dto.js";

/**
 * How the connection's state reads (github.md §3): `ok`, `locked` (the token can't be read: the
 * `SCAFFOLD_SECRET_KEY` it was stored under is missing, malformed or changed) or `expired` (past the
 * expiry GitHub reported).
 */
export type GitHubConnectionStatus = "ok" | "locked" | "expired";

/**
 * The instance's GitHub connection as an admin sees it (decisions.md D63 (4)). Never the token: only
 * its last four characters. Every field but `connected` is null when nothing is connected.
 */
export interface GitHubConnectionDTO {
  connected: boolean;
  status: GitHubConnectionStatus | null;
  /** Why the status isn't `ok`, and what to do about it; null when it is. */
  status_reason: string | null;
  /** The GitHub user the token belongs to. */
  login: string | null;
  token_last4: string | null;
  /** A classic token's scopes; null for a fine-grained token (GitHub reports none). */
  scopes: string[] | null;
  expires_at: string | null;
  connected_by: string | null;
  connected_at: string | null;
  verified_at: string | null;
  /**
   * Each repo of a non-archived space with its sync state (last synced, last error, rate-limited
   * until; github.md §6). Only on the status (`GET /api/github/connection`, `scaffold-admin github status`), not on connect's answer.
   */
  repos?: RepoSyncStatusDTO[];
}

/** What a member sees of the connection: whether there is one, and as whom. */
export interface GitHubConnectionSummaryDTO {
  connected: boolean;
  login: string | null;
}

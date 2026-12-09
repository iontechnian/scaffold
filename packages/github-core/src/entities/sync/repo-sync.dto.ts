/**
 * What happened to one repo in a pass:
 * - `synced`: the pass reached the cursor; it moved.
 * - `fresh`: "sync now" skipped it, synced less than 30 seconds ago.
 * - `busy`: another process holds its lease and is syncing it.
 * - `rate_limited`: GitHub's rate limit (or the reserve) stopped it, or it is still waiting for the window to reset.
 * - `failed`: an error stopped it (recorded as its `last_error`); the other repos went on.
 * - `stopped`: the server shut down during the pass.
 * Every outcome but `synced` leaves the cursor where it was, so the next pass covers the gap again.
 */
export type RepoSyncOutcome = "synced" | "fresh" | "busy" | "rate_limited" | "failed" | "stopped";

/** One repo's result in a `SyncReportDTO`. */
export interface RepoSyncResultDTO {
  /** `owner/name`. */
  repo: string;
  /** The keys of the non-archived spaces that work against it. */
  spaces: string[];
  outcome: RepoSyncOutcome;
  /** Pull requests read from GitHub in this pass. */
  pull_requests: number;
  /** Of those, the ones whose cache or links changed. */
  changed: number;
  /** Why it failed or was rate limited, or what GitHub withheld; null when nothing went wrong. */
  error: string | null;
  rate_limited_until: string | null;
  /** When its last complete pass ended (this one's, if it was `synced`). */
  last_synced_at: string | null;
}

/** What a pass did (`POST /api/github/sync`, `scaffold-admin github sync`, the poller). */
export interface SyncReportDTO {
  /** Why nothing was synced (GitHub not connected, or its token locked or expired), with what to do; null when the repos were looked at. */
  skipped: { message: string; hint: string | null } | null;
  repos: RepoSyncResultDTO[];
}

/** One repo's sync state, as admins see it in `GET /api/github/connection` (`repos`). */
export interface RepoSyncStatusDTO {
  repo: string;
  spaces: string[];
  /** The newest PR update the last complete pass reached; null before the first. */
  cursor: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  rate_limited_until: string | null;
  /** A process holds its lease right now. */
  syncing: boolean;
}

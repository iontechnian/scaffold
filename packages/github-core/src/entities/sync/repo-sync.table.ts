/** `github_repo_sync`: one row per repository sync has seen (GH-7, github.md §6). Times are ISO text. */
export interface GitHubRepoSyncTable {
  /** GitHub's repository id, as text (as `github_space_repos.repo_id`). */
  repo_id: string;
  /** The newest PR `updated_at` the last complete pass reached; null before the first one. */
  cursor: string | null;
  /** When the last complete pass ended. */
  last_synced_at: string | null;
  /** When a pass last took the lease, whatever came of it: sync now's 30-second skip reads it. */
  last_attempt_at: string | null;
  /**
   * Above 0 when the next pass must list the open PRs again: one older than the cursor couldn't be
   * stored (1), or a space with the repo was unarchived (counted up by `requestRelist`, GH-19).
   */
  relist_open: number;
  /** Why the last pass failed, or what GitHub withheld on the last complete one; null when all went well. */
  last_error: string | null;
  /** Until when the repo isn't synced, after GitHub's rate limit (or the reserve) was reached. */
  rate_limited_until: string | null;
  /** Until when the process that took the lease syncs the repo alone; null when nobody holds it. */
  lease_until: string | null;
  /** Who holds the lease (one id per pass), so only that pass renews, records and releases it. */
  lease_owner: string | null;
}

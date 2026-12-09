import type { Db } from "../../shared/db.js";
import type { GitHubRepoSyncTable } from "./repo-sync.table.js";

/** What a complete pass records, with the lease released. */
export interface SyncSuccess {
  cursor: string | null;
  last_synced_at: string;
  /** What GitHub withheld on the pass, or the PRs that couldn't be stored; null when all went well. */
  last_error: string | null;
  /** Set when the pass ended below the rate-limit reserve: the repo waits until then. */
  rate_limited_until: string | null;
}

/**
 * Sync state rows, one per repository. Stateless; every method takes the executor. The lease is a
 * conditional update of `lease_until` (dialect-neutral: ISO text compares in time order), and every
 * write a pass makes is conditional on its `lease_owner`, so a pass that lost its lease changes nothing.
 */
export class RepoSyncRepository {
  /** Creates the repo's row if it has none, ignoring a conflict, so two processes never race to create it. */
  async ensure(db: Db, repoId: string): Promise<void> {
    await db
      .insertInto("github_repo_sync")
      .values({ repo_id: repoId, cursor: null, last_synced_at: null, last_error: null, rate_limited_until: null, lease_until: null, lease_owner: null })
      .onConflict((oc) => oc.column("repo_id").doNothing())
      .execute();
  }

  get(db: Db, repoId: string): Promise<GitHubRepoSyncTable | undefined> {
    return db.selectFrom("github_repo_sync").selectAll().where("repo_id", "=", repoId).executeTakeFirst();
  }

  /** The rows of these repos. */
  async many(db: Db, repoIds: readonly string[]): Promise<Map<string, GitHubRepoSyncTable>> {
    if (!repoIds.length) return new Map();
    const rows = await db.selectFrom("github_repo_sync").selectAll().where("repo_id", "in", [...repoIds]).execute();
    return new Map(rows.map((r) => [r.repo_id, r]));
  }

  /** Takes the lease when nobody holds it (or it ran out); true when this owner got it. */
  async lease(db: Db, repoId: string, owner: string, now: string, until: string): Promise<boolean> {
    const res = await db
      .updateTable("github_repo_sync")
      .set({ lease_until: until, lease_owner: owner })
      .where("repo_id", "=", repoId)
      .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", now)]))
      .executeTakeFirst();
    return Number(res.numUpdatedRows) === 1;
  }

  /** Extends a lease this owner still holds; false when it was lost (it ran out and another took it). */
  async renew(db: Db, repoId: string, owner: string, until: string): Promise<boolean> {
    const res = await db.updateTable("github_repo_sync").set({ lease_until: until }).where("repo_id", "=", repoId).where("lease_owner", "=", owner).executeTakeFirst();
    return Number(res.numUpdatedRows) === 1;
  }

  /** A complete pass: the new cursor and time, rate limit cleared, lease released. */
  async succeed(db: Db, repoId: string, owner: string, done: SyncSuccess): Promise<void> {
    await db
      .updateTable("github_repo_sync")
      .set({ ...done, lease_until: null, lease_owner: null })
      .where("repo_id", "=", repoId)
      .where("lease_owner", "=", owner)
      .execute();
  }

  /** A pass cut short: the cursor stays; the error (and rate limit) are recorded and the lease released. */
  async fail(db: Db, repoId: string, owner: string, error: string, rateLimitedUntil: string | null = null): Promise<void> {
    await db
      .updateTable("github_repo_sync")
      .set({ last_error: error, rate_limited_until: rateLimitedUntil, lease_until: null, lease_owner: null })
      .where("repo_id", "=", repoId)
      .where("lease_owner", "=", owner)
      .execute();
  }

  /**
   * Records a rate limit on a repo the pass didn't lease (the token's budget is shared by every repo).
   * The one write not made under a lease: it skips a repo whose lease another process holds, so a
   * running pass's state isn't changed under it.
   */
  async rateLimited(db: Db, repoId: string, until: string, error: string, now: string): Promise<void> {
    await db
      .updateTable("github_repo_sync")
      .set({ rate_limited_until: until, last_error: error })
      .where("repo_id", "=", repoId)
      .where((eb) => eb.or([eb("lease_until", "is", null), eb("lease_until", "<", now)]))
      .execute();
  }

  /** Forgets every repo's rate limit: a new token has its own budget. */
  async clearRateLimits(db: Db): Promise<void> {
    await db.updateTable("github_repo_sync").set({ rate_limited_until: null }).where("rate_limited_until", "is not", null).execute();
  }

  /**
   * Forgets the repo's cursor, so its next pass is a first pass again (30 days, then every open PR):
   * a space newly given the repo gets the PRs that already name its tasks linked. Upserts are
   * idempotent, so PRs already cached change nothing.
   */
  async rewind(db: Db, repoId: string): Promise<void> {
    await db.updateTable("github_repo_sync").set({ cursor: null }).where("repo_id", "=", repoId).execute();
  }

  /** Lets go of a lease without recording anything (a pass stopped on shutdown). */
  async release(db: Db, repoId: string, owner: string): Promise<void> {
    await db.updateTable("github_repo_sync").set({ lease_until: null, lease_owner: null }).where("repo_id", "=", repoId).where("lease_owner", "=", owner).execute();
  }
}

import type { ExpressionBuilder } from "kysely";
import type { GitHubDB } from "../../db/schema.js";
import type { Db } from "../../shared/db.js";
import type { GitHubRepoSyncTable } from "./repo-sync.table.js";

/** What a complete pass records, with the lease released. */
export interface SyncSuccess {
  cursor: string | null;
  last_synced_at: string;
  /** What GitHub withheld on the pass, or the PRs that couldn't be stored; null when all went well. */
  last_error: string | null;
  /** 1 when an open PR older than the cursor couldn't be stored, so the next pass lists the open PRs again. */
  relist_open: number;
  /** Set when the pass ended below the rate-limit reserve: the repo waits until then. */
  rate_limited_until: string | null;
}

/** What a pass read from its row when it took the lease: `succeed` keeps what changed since. */
export interface SyncStart {
  cursor: string | null;
  relist_open: number;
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
      .values({ repo_id: repoId, cursor: null, last_synced_at: null, last_attempt_at: null, relist_open: 0, last_error: null, rate_limited_until: null, lease_until: null, lease_owner: null })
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
      .set({ lease_until: until, lease_owner: owner, last_attempt_at: now })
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

  /**
   * A complete pass: the new cursor and time, the lease released. `before` is the cursor and
   * `relist_open` the pass started from: if the cursor changed meanwhile (`rewind`, a space newly
   * given the repo), it stays as rewound, so the next pass is still a first pass; if `relist_open`
   * did (`requestRelist`), it stays as requested; everything else is recorded.
   */
  async succeed(db: Db, repoId: string, owner: string, before: SyncStart, done: SyncSuccess): Promise<void> {
    const { relist_open, ...rest } = done;
    // A relist requested during the pass (a space unarchived, `requestRelist`) outlives it: the pass's
    // own value is written only when `relist_open` is still what the pass started from.
    const relist = (eb: ExpressionBuilder<GitHubDB, "github_repo_sync">) => eb.case().when("relist_open", "=", before.relist_open).then(relist_open).else(eb.ref("relist_open")).end();
    const res = await db
      .updateTable("github_repo_sync")
      .set((eb) => ({ ...rest, relist_open: relist(eb), lease_until: null, lease_owner: null }))
      .where("repo_id", "=", repoId)
      .where("lease_owner", "=", owner)
      .where((eb) => (before.cursor === null ? eb("cursor", "is", null) : eb("cursor", "=", before.cursor)))
      .executeTakeFirst();
    if (Number(res.numUpdatedRows) === 1) return;
    const { cursor: _rewound, ...kept } = rest;
    await db
      .updateTable("github_repo_sync")
      .set((eb) => ({ ...kept, relist_open: relist(eb), lease_until: null, lease_owner: null }))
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

  /** Forgets every repo's rate limit, and the error that reported it: a new token has its own budget. */
  async clearRateLimits(db: Db): Promise<void> {
    await db.updateTable("github_repo_sync").set({ rate_limited_until: null, last_error: null }).where("rate_limited_until", "is not", null).execute();
  }

  /**
   * Forgets the repo's cursor, so its next pass is a first pass again (30 days, then every open PR):
   * a space newly given the repo gets the PRs that already name its tasks linked. Upserts are
   * idempotent, so PRs already cached change nothing.
   */
  async rewind(db: Db, repoId: string): Promise<void> {
    await db.updateTable("github_repo_sync").set({ cursor: null }).where("repo_id", "=", repoId).execute();
  }

  /**
   * Asks the repo's next pass to list its open PRs again (a space with the repo was unarchived, so
   * PRs naming its tasks that weren't linked while it was archived link now; GH-19). Creates the
   * row if needed and counts the request up rather than setting 1, so a pass already running when
   * it is made (which may have read the space as archived) can't clear it (`succeed`).
   */
  async requestRelist(db: Db, repoId: string): Promise<void> {
    await this.ensure(db, repoId);
    await db.updateTable("github_repo_sync").set((eb) => ({ relist_open: eb("relist_open", "+", 1) })).where("repo_id", "=", repoId).execute();
  }

  /** Lets go of a lease without recording anything (a pass stopped on shutdown). */
  async release(db: Db, repoId: string, owner: string): Promise<void> {
    await db.updateTable("github_repo_sync").set({ lease_until: null, lease_owner: null }).where("repo_id", "=", repoId).where("lease_owner", "=", owner).execute();
  }
}

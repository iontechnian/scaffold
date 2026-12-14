import { randomUUID } from "node:crypto";
import { requireAdmin, ScaffoldError, type ActorScope, type Clock, type LinkRegistry } from "@scaffold/platform-core";
import type { GitHubApi } from "../../api/github-api.port.js";
import type { GitHubPartialError, GitHubPullRequest, PullRequestPage } from "../../api/github-api.types.js";
import type { Db } from "../../shared/db.js";
import type { GitHubClients } from "../connection/github-clients.js";
import type { UpsertedPullRequest } from "../pull-request/pull-request.dto.js";
import { resolveSpace } from "../space-repo/space-ref.js";
import type { SpaceRepoRepository } from "../space-repo/space-repo.repository.js";
import { belowReserve, rateLimitOf, RateLimitReached } from "./rate-limit.js";
import type { RepoSyncOutcome, RepoSyncResultDTO, RepoSyncStatusDTO, SyncReportDTO } from "./repo-sync.dto.js";
import type { RepoSyncRepository } from "./repo-sync.repository.js";
import type { SyncNowInput } from "./repo-sync.shapes.js";
import { earlier, FRESH_MS, LEASE_MS, later, PENDING_CHECKS_MS, plus, walkSince, within } from "./sync-window.js";

/** What sync needs of the pull request service: GH-5's idempotent write of a PR as GitHub has it. */
export interface PullRequestUpserter {
  upsertFromGitHub(pr: GitHubPullRequest): Promise<UpsertedPullRequest>;
}

/** What sync reads of the pull request cache: whether a repo has open PRs with pending checks. */
export interface PendingChecks {
  hasPendingChecks(db: Db, repoId: string, since: string): Promise<boolean>;
}

/** A repo sync works on: GitHub's id, its name as the spaces store it, and the live spaces that have it. */
interface LiveRepo {
  repo_id: string;
  owner: string;
  name: string;
  spaces: string[];
}

export interface SyncOptions {
  /** Only this space's repo (key, id or `space://` link). */
  space?: string;
  /** Skip a repo a pass started on (or completed) less than this long ago (`fresh`). */
  freshMs?: number;
  /** Stops the pass between pages (the server shutting down); the cursor stays. */
  signal?: AbortSignal;
}

/** Ends a pass without recording anything: the server is stopping. */
class Stopped extends Error {}
/** Ends a pass whose lease ran out and was taken by another process, which now syncs the repo. */
class LeaseLost extends Error {}

const HAS_NO_REPO_HINT = "An admin sets the space's repo first: scaffold-admin github repo set <SPACE> <owner/name> (or Space settings).";

/**
 * Keeps cached pull requests current by polling (docs/suite/github.md §6, decisions.md D66), per
 * repository: the distinct repos of the non-archived spaces, each synced by one process at a time
 * under a lease (`github_repo_sync`). A pass walks the repo's PRs newest first back to the cursor
 * minus an overlap and feeds each to `PullRequestService.upsertFromGitHub`; the cursor moves to the
 * newest `updated_at` seen only when the walk got all the way back, so a pass cut short (rate limit,
 * error, shutdown, lost lease) is covered again by the next. A repo's first pass walks back 30 days,
 * then lists every open PR. One repo's failure is recorded on it and the others go on; a rate limit
 * stops the pass, since the token's budget is shared by every repo.
 *
 * The status automation (§7) isn't run here: whoever started the pass (the poller, sync now) runs it
 * once afterwards with its own handle (GH-8). The sync's own bookkeeping writes no activity; the
 * upserts log what changed on the PRs and their links.
 */
export class PullRequestSync {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: RepoSyncRepository,
    private readonly spaceRepos: SpaceRepoRepository,
    private readonly clients: GitHubClients,
    private readonly pullRequests: PullRequestUpserter,
    private readonly prRows: PendingChecks,
    private readonly links: LinkRegistry,
    private readonly clock: Clock,
  ) {}

  /**
   * "Sync now" (any signed-in caller): the same pass, skipping repos a pass started on in the last
   * 30 seconds, whatever came of it. `signal` lets the server stop it on shutdown.
   */
  syncNow(input: SyncNowInput = {}, options: Pick<SyncOptions, "signal"> = {}): Promise<SyncReportDTO> {
    return this.syncAll({ space: input.space, freshMs: FRESH_MS, signal: options.signal });
  }

  /** One pass over every live repo (or one space's), in turn. Not connected, or a locked or expired token, skips it with the reason. */
  async syncAll(options: SyncOptions = {}): Promise<SyncReportDTO> {
    const all = await this.liveRepos();
    const repos = options.space ? [await this.repoOf(all, options.space)] : all;
    let api: GitHubApi;
    try {
      api = await this.clients.client(this.db);
    } catch (err) {
      if (err instanceof ScaffoldError && err.code === "VALIDATION") return { skipped: { message: err.message, hint: err.hint ?? null }, repos: [] };
      throw err;
    }
    const results: RepoSyncResultDTO[] = [];
    let budget: RateLimitReached | null = null;
    for (const repo of repos) {
      let result: RepoSyncResultDTO;
      try {
        result = await this.syncRepo(api, repo, options, budget);
      } catch (err) {
        // A bookkeeping write that failed (the database, not GitHub): this repo failed, the others go on.
        result = { ...emptyResult(repo, "failed"), error: errorMessage(err) };
      }
      if (result.rate_limited_until && !budget && (result.outcome === "rate_limited" || result.outcome === "synced")) {
        budget = new RateLimitReached(result.rate_limited_until, `GitHub's rate limit is down to its reserve; syncing again after ${result.rate_limited_until}.`);
      }
      results.push(result);
    }
    return { skipped: null, repos: results };
  }

  /** Forgets every repo's rate limit, on the executor given: connecting a new token (its own budget). */
  clearRateLimits(db: Db): Promise<void> {
    return this.rows.clearRateLimits(db);
  }

  /** Each live repo's sync state (admins: `GET /api/github/connection`'s `repos`). */
  async statuses(): Promise<RepoSyncStatusDTO[]> {
    requireAdmin(this.scope, "Reading the GitHub sync status", "scaffold-admin github status");
    const repos = await this.liveRepos();
    const rows = await this.rows.many(this.db, repos.map((r) => r.repo_id));
    const now = this.clock.now();
    return repos.map((r) => {
      const row = rows.get(r.repo_id);
      return {
        repo: `${r.owner}/${r.name}`,
        spaces: r.spaces,
        cursor: row?.cursor ?? null,
        last_synced_at: row?.last_synced_at ?? null,
        last_error: row?.last_error ?? null,
        rate_limited_until: row?.rate_limited_until ?? null,
        syncing: !!row?.lease_until && Date.parse(row.lease_until) > Date.parse(now),
      };
    });
  }

  private async syncRepo(api: GitHubApi, repo: LiveRepo, options: SyncOptions, budget: RateLimitReached | null): Promise<RepoSyncResultDTO> {
    const done = (outcome: RepoSyncOutcome, extra: Partial<RepoSyncResultDTO> = {}): RepoSyncResultDTO => ({ ...emptyResult(repo, outcome), ...extra });
    if (options.signal?.aborted) return done("stopped");
    await this.rows.ensure(this.db, repo.repo_id);
    const state = (await this.rows.get(this.db, repo.repo_id))!;
    const now = this.clock.now();
    const last = { last_synced_at: state.last_synced_at };
    if (budget) {
      await this.rows.rateLimited(this.db, repo.repo_id, budget.until, budget.message, now);
      return done("rate_limited", { ...last, error: budget.message, rate_limited_until: budget.until });
    }
    if (state.rate_limited_until && Date.parse(state.rate_limited_until) > Date.parse(now)) return done("rate_limited", { ...last, error: state.last_error, rate_limited_until: state.rate_limited_until });
    // Fresh counts any recent pass, failed or cut short too, so repeated presses can't spend the budget.
    if (options.freshMs && within(later(state.last_synced_at, state.last_attempt_at), now, options.freshMs)) return done("fresh", last);
    const owner = randomUUID();
    if (!(await this.rows.lease(this.db, repo.repo_id, owner, now, plus(now, LEASE_MS)))) return done("busy", last);

    const ref = { owner: repo.owner, name: repo.name };
    const seen = new Set<number>();
    const withheld: GitHubPartialError[] = [];
    const failed: { number: number; message: string }[] = [];
    let newest: string | null = null;
    /** The oldest `updated_at` of a PR that couldn't be stored: the cursor stops there, so the next pass tries it again. */
    let oldestFailed: string | null = null;
    /** Where the cursor can't reach back to (set before the open-PR listing): a failed PR older than it needs that listing again. */
    let floor: string | null = null;
    let relist = 0;
    let changed = 0;
    /** Set once a page left less than the reserve: one more page (already paid for) is read, none after it. */
    let low: string | null = null;
    const walk = async (pages: AsyncIterable<PullRequestPage>) => {
      for await (const page of pages) {
        for (const pr of page.pull_requests) {
          if (seen.has(pr.number)) continue;
          seen.add(pr.number);
          newest = later(newest, pr.updated_at);
          try {
            if ((await this.pullRequests.upsertFromGitHub(pr)).changed) changed++;
          } catch (err) {
            // One PR that can't be stored doesn't stop the others. One older than the walk's reach
            // (from the open-PR listing) is retried by listing the open PRs again next pass.
            failed.push({ number: pr.number, message: errorMessage(err) });
            if (floor && Date.parse(pr.updated_at) < Date.parse(floor)) relist = 1;
            else oldestFailed = earlier(oldestFailed, pr.updated_at);
          }
        }
        withheld.push(...(page.partial ?? []));
        // Below the reserve, the walk stops before fetching another page; a page that was the last
        // one (has_next false) still completes the walk, so nothing it read is thrown away.
        low = belowReserve(page.rate_limit, this.clock.now()) ?? low;
        if (low && page.has_next) throw new RateLimitReached(low, `GitHub's rate limit is down to its reserve; syncing again after ${low}.`);
        if (options.signal?.aborted) throw new Stopped();
        if (!(await this.rows.renew(this.db, repo.repo_id, owner, plus(this.clock.now(), LEASE_MS)))) throw new LeaseLost();
      }
    };
    const counts = () => ({ pull_requests: seen.size, changed });
    try {
      // The cursor and relist_open the pass works from are read under the lease: a pass that ended
      // between the read above and the lease may have moved them, and `succeed` compares against these
      // to keep a rewind or a relist request made while this pass runs.
      const start = (await this.rows.get(this.db, repo.repo_id))!;
      const since = walkSince(start.cursor, now);
      await walk(api.pullRequestsUpdatedSince(ref, since));
      floor = since;
      // A repo's first pass lists every open PR, so one untouched for longer than the window still
      // links; so does a pass after one whose open PR couldn't be stored (relist_open). Otherwise the
      // open PRs are listed again while a recently updated one's checks are pending: CI finishing
      // doesn't change a PR's updated_at, so the incremental walk wouldn't see it. That last re-read
      // is optional: below the reserve it is skipped and the pass completes.
      const mustList = !start.cursor || start.relist_open > 0;
      if (mustList || (!low && (await this.prRows.hasPendingChecks(this.db, repo.repo_id, plus(now, -PENDING_CHECKS_MS))))) {
        if (low) throw new RateLimitReached(low, `GitHub's rate limit is down to its reserve; syncing again after ${low}.`);
        await walk(api.openPullRequests(ref));
      }
      const syncedAt = this.clock.now();
      const error = [failedMessage(failed), withheldMessage(withheld)].filter(Boolean).join(" ") || null;
      const reached = oldestFailed ? earlier(newest, oldestFailed) : newest;
      await this.rows.succeed(this.db, repo.repo_id, owner, start, { cursor: later(start.cursor ?? since, reached), last_synced_at: syncedAt, last_error: error, rate_limited_until: low, relist_open: relist });
      return done("synced", { ...counts(), error, last_synced_at: syncedAt, rate_limited_until: low });
    } catch (err) {
      if (err instanceof Stopped) {
        await this.rows.release(this.db, repo.repo_id, owner);
        return done("stopped", { ...last, ...counts() });
      }
      if (err instanceof LeaseLost) return done("busy", { ...last, ...counts() });
      const limited = rateLimitOf(err, this.clock.now());
      if (limited) {
        await this.rows.fail(this.db, repo.repo_id, owner, limited.message, limited.until);
        return done("rate_limited", { ...last, ...counts(), error: limited.message, rate_limited_until: limited.until });
      }
      const message = errorMessage(err);
      await this.rows.fail(this.db, repo.repo_id, owner, message);
      return done("failed", { ...last, ...counts(), error: message });
    } finally {
      // Whatever happened above, this pass no longer holds the lease (a no-op once recorded or lost).
      await this.rows.release(this.db, repo.repo_id, owner).catch(() => undefined);
    }
  }

  /** The distinct repos of the non-archived spaces (through their `space://` links), each with those spaces' keys. */
  private async liveRepos(): Promise<LiveRepo[]> {
    const rows = await this.spaceRepos.all(this.db);
    if (!rows.length) return [];
    const spaces = await this.links.describe(rows.map((r) => `space://${r.space_id}`), this.db);
    const repos = new Map<string, LiveRepo>();
    for (const r of rows) {
      const d = spaces.get(`space://${r.space_id}`);
      if (!d?.exists || d.archived || !d.readable) continue;
      const repo = repos.get(r.repo_id) ?? { repo_id: r.repo_id, owner: r.owner, name: r.name, spaces: [] };
      repo.spaces.push(d.readable.slice("space://".length));
      repos.set(r.repo_id, repo);
    }
    return [...repos.values()].map((r) => ({ ...r, spaces: r.spaces.sort() })).sort((a, b) => `${a.owner}/${a.name}`.localeCompare(`${b.owner}/${b.name}`));
  }

  /** The repo of one space, which must have one and not be archived. */
  private async repoOf(live: LiveRepo[], space: string): Promise<LiveRepo> {
    const s = await resolveSpace(this.links, this.db, space);
    const row = await this.spaceRepos.get(this.db, s.id);
    if (!row) throw new ScaffoldError("VALIDATION", `${s.key} has no GitHub repo, so there is nothing to sync.`, HAS_NO_REPO_HINT);
    const repo = live.find((r) => r.repo_id === row.repo_id && r.spaces.includes(s.key));
    if (!repo) throw new ScaffoldError("VALIDATION", `${s.key} is archived, so its repo isn't synced for it.`, "Unarchive the space, or sync another space with the same repo.");
    return repo;
  }
}

/** A result with nothing read yet. */
function emptyResult(repo: LiveRepo, outcome: RepoSyncOutcome): RepoSyncResultDTO {
  return { repo: `${repo.owner}/${repo.name}`, spaces: repo.spaces, outcome, pull_requests: 0, changed: 0, error: null, rate_limited_until: null, last_synced_at: null };
}

/** The PRs a pass couldn't store, or null. They are read again next pass (the cursor stops at them). */
function failedMessage(failed: readonly { number: number; message: string }[]): string | null {
  if (!failed.length) return null;
  const shown = failed.slice(0, 3).map((f) => `#${f.number}: ${f.message}`).join("; ");
  return `${failed.length} pull request${failed.length === 1 ? "" : "s"} couldn't be stored and will be tried again next pass (${shown}${failed.length > 3 ? "; ..." : ""}).`;
}

/** A failure as `last_error` keeps it: the message, and the hint when it says what to do. */
function errorMessage(err: unknown): string {
  if (err instanceof ScaffoldError) return err.hint ? `${err.message} ${err.hint}` : err.message;
  return err instanceof Error ? err.message : String(err);
}

/** What GitHub withheld on a complete pass (fields the token can't read), once per kind, or null. */
function withheldMessage(withheld: readonly GitHubPartialError[]): string | null {
  if (!withheld.length) return null;
  const kinds = [...new Set(withheld.map((w) => `${w.type}: ${w.message}`))];
  const shown = kinds.slice(0, 3).join("; ");
  return `GitHub withheld some fields (the token may lack a permission, e.g. Commit statuses or Contents: read): ${shown}${kinds.length > 3 ? `; and ${kinds.length - 3} more` : ""}`;
}

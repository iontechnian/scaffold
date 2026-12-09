import { invalid, requireAdmin, ScaffoldError, type ActorScope, type LinkRegistry } from "@scaffold/platform-core";
import { GitHubApiError } from "../../api/github-api-error.js";
import type { Db } from "../../shared/db.js";
import { automationState } from "../automation/automation-state.js";
import type { GitHubClients } from "../connection/github-clients.js";
import type { PullRequestRepository } from "../pull-request/pull-request.repository.js";
import type { PullRequestService } from "../pull-request/pull-request.service.js";
import { resolveSpace } from "../space-repo/space-ref.js";
import type { SpaceRepoRepository } from "../space-repo/space-repo.repository.js";
import type { GitHubSpaceReposTable } from "../space-repo/space-repo.table.js";
import type { BackfillTaskerServices } from "./backfill-services.port.js";
import { inRepo, metadataPullRequests } from "./metadata-pr.js";
import type { PrBackfillReportDTO } from "./pr-backfill.dto.js";

export const BACKFILL_CLI = "scaffold-admin github backfill [SPACE]";
const PAGE = 200;
/** `queryTasks` reads at most this many tasks per query. */
const QUERY_CAP = 5000;

interface BackfillSpace {
  id: string;
  key: string;
  repo: GitHubSpaceReposTable;
}

/**
 * The one-off backfill from `metadata.pr` (GH-9, docs/suite/github.md §7 and §9): tasks built before
 * the integration recorded their PR's URL there (docs/task-workflow.md). For each non-archived space
 * with a repo (or the one asked for), it reads its tasks' `metadata.pr`, and links each URL of the
 * space's repo as a manual link through `PullRequestService.link` (which fetches the PR), with
 * `backfill` set, so the link starts with `acted_state` at the PR's current automation state and the
 * status automation never acts on these old PRs. Admin-only.
 *
 * Idempotent: a PR the task already has a live link to is skipped before GitHub is called, and so is
 * one someone unlinked by hand (its tombstone stands). Other repos' URLs and values that aren't PR
 * URLs are reported as skipped. A failed link (GitHub has no such PR) is reported and the run goes
 * on, except that once GitHub refuses access to a space's repo its other PRs aren't tried; GitHub
 * unreachable, rate-limited or refusing the token stops the run, since every later link would fail
 * the same way, and running it again carries on from there.
 *
 * Tasker's services come in as an argument at run time (`svc.services.prBackfill.run(svc.services)`),
 * typed structurally, as the automation takes them (D67), so github-core doesn't import tasker-core.
 */
export class PrBackfillService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaceRepos: SpaceRepoRepository,
    private readonly prRows: PullRequestRepository,
    private readonly pullRequests: Pick<PullRequestService, "link">,
    private readonly clients: GitHubClients,
    private readonly links: LinkRegistry,
  ) {}

  async run(tasker: BackfillTaskerServices, input: { space?: string } = {}): Promise<PrBackfillReportDTO> {
    requireAdmin(this.scope, "Backfilling pull request links from metadata.pr", BACKFILL_CLI);
    const spaces = await this.spaces(input.space);
    const out: PrBackfillReportDTO = { spaces: [], linked: [], skipped: [] };
    // Not connected (or a locked or expired token) fails every link alike: say so once, up front.
    if (spaces.length) await this.clients.client(this.db);
    for (const space of spaces) {
      const repo = `${space.repo.owner}/${space.repo.name}`;
      const { tasks, complete } = await this.tasksWithPr(tasker, space.key);
      out.spaces.push({ space: space.key, repo, tasks_with_pr: tasks.length, complete });
      // Set when GitHub refuses the repo: every other PR of it would be refused the same way.
      let refused: string | null = null;
      for (const task of tasks) {
        const seen = new Set<number>();
        for (const pr of metadataPullRequests(task.metadata)) {
          const skip = (reason: PrBackfillReportDTO["skipped"][number]["reason"], detail: string) => out.skipped.push({ task: task.ref, value: pr.value, reason, detail });
          if (pr.owner === null) {
            skip("not_a_pull_request", "not a github.com pull request URL");
            continue;
          }
          const full = `${pr.owner}/${pr.name}#${pr.number}`;
          if (!inRepo(pr, space.repo)) {
            skip("other_repo", `${full} isn't in ${space.key}'s repo ${repo}`);
            continue;
          }
          // The same PR twice in one task (its URL and its /files page, say) is linked once.
          if (seen.has(pr.number)) {
            skip("already_linked", `${full} is listed twice in ${task.ref}'s metadata.pr`);
            continue;
          }
          seen.add(pr.number);
          const cached = await this.prRows.byRepoNumber(this.db, space.repo.repo_id, pr.number);
          const link = cached ? await this.prRows.link(this.db, task.id, cached.id) : undefined;
          if (link?.removed === null) {
            skip("already_linked", `${full} is already linked to ${task.ref}`);
            continue;
          }
          if (link?.removed === "unlinked") {
            skip("unlinked", `${full} was unlinked from ${task.ref} by hand; link_pull_request links it again`);
            continue;
          }
          if (refused) {
            skip("failed", refused);
            continue;
          }
          try {
            const done = await this.pullRequests.link({ task: task.id, pull_request: `${space.repo.owner}/${space.repo.name}#${pr.number}` }, { backfill: true });
            out.linked.push({ task: task.ref, pull_request: `${done.pull_request.repo}#${done.pull_request.number}`, state: automationState(done.pull_request) });
          } catch (err) {
            if (!(err instanceof ScaffoldError) || stops(err)) throw err;
            const why = err.hint ? `${err.message} ${err.hint}` : err.message;
            if (err instanceof GitHubApiError && err.reason === "forbidden") refused = `not tried: GitHub refused access to ${repo} (${why})`;
            skip("failed", why);
          }
        }
      }
    }
    return out;
  }

  /** The space asked for (VALIDATION without a repo, or archived), or every non-archived space with a repo, by key. */
  private async spaces(wanted: string | undefined): Promise<BackfillSpace[]> {
    if (wanted !== undefined) {
      const s = await resolveSpace(this.links, this.db, wanted);
      const repo = await this.spaceRepos.get(this.db, s.id);
      if (!repo) throw invalid(`${s.key} has no GitHub repository, so there is nothing to backfill.`, `An admin sets it first: \`scaffold-admin github repo set ${s.key} <owner/name>\`.`);
      const d = (await this.links.describe([`space://${s.id}`], this.db)).get(`space://${s.id}`);
      if (d?.archived) throw invalid(`${s.key} is archived, so GitHub leaves its tasks alone.`, "Unarchive the space first, or backfill another space.");
      return [{ ...s, repo }];
    }
    const repos = await this.spaceRepos.all(this.db);
    if (!repos.length) return [];
    const found = await this.links.describe(repos.map((r) => `space://${r.space_id}`), this.db);
    const out: BackfillSpace[] = [];
    for (const repo of repos) {
      const d = found.get(`space://${repo.space_id}`);
      if (d?.exists && !d.archived && d.readable) out.push({ id: repo.space_id, key: d.readable.slice("space://".length), repo });
    }
    return out.sort((a, b) => a.key.localeCompare(b.key));
  }

  /**
   * The space's tasks (closed ones included, archived ones not) that have a `metadata.pr`, by number.
   * `complete` is false when the query's cap (`queryTasks` reads at most 5000 tasks) cut the list short.
   */
  private async tasksWithPr(tasker: BackfillTaskerServices, space: string): Promise<{ tasks: { id: string; ref: string; metadata: Record<string, unknown> | null }[]; complete: boolean }> {
    // "priority" ends on the task number, so pages don't shift between queries.
    const refs = new Set<string>();
    let total = 0;
    for (let offset = 0; ; offset += PAGE) {
      const page = await tasker.tasks.queryTasks({ space, include_closed: true, sort: "priority", limit: PAGE, offset });
      for (const t of page.tasks) refs.add(t.ref);
      total = page.total;
      if (!page.has_more || !page.tasks.length) break;
    }
    const out = [];
    const number = (ref: string) => Number(ref.slice(ref.lastIndexOf("-") + 1));
    for (const ref of [...refs].sort((a, b) => number(a) - number(b))) {
      const t = await tasker.tasks.getTask({ task: ref, comments: "none", activity: false });
      if (t.metadata?.pr !== undefined && t.metadata.pr !== null) out.push(t);
    }
    return { tasks: out, complete: total < QUERY_CAP };
  }
}

/** Failures that would fail every later link too: GitHub unreachable, rate-limited, or the token refused. */
function stops(err: ScaffoldError): boolean {
  return err instanceof GitHubApiError && (err.reason === "rate_limited" || err.reason === "unavailable" || err.reason === "unauthorized");
}

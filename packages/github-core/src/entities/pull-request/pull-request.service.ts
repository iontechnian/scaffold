import { notFound, ScaffoldError, type ActivityLogger, type ActorScope, type Clock, type IdGenerator, type LinkRegistry } from "@scaffold/platform-core";
import { GitHubApiError } from "../../api/github-api-error.js";
import type { GitHubPullRequest } from "../../api/github-api.types.js";
import type { Db } from "../../shared/db.js";
import type { SubjectActivityPort } from "../../subject-activity.port.js";
import { automationState } from "../automation/automation-state.js";
import type { GitHubClients } from "../connection/github-clients.js";
import type { SpaceRepoRepository } from "../space-repo/space-repo.repository.js";
import { autoLinkedSummary, backfillLinkSummary, droppedSummary, manualFromAutoSummary, manualLinkSummary, transitionSummary, unlinkSummary } from "./pr-activity.js";
import { bodyRefs, matchRefs, type MatchedRef } from "./pr-matching.js";
import { parsePullRequestRef, PULL_REQUEST_FORMS, shownRef, type PullRequestRef } from "./pull-request-ref.js";
import { pullRequestDto, stablePrLink, taskPullRequestView } from "./pull-request-view.js";
import type { TaskPullRequestView, UnlinkedPullRequestDTO, UpsertedPullRequest } from "./pull-request.dto.js";
import type { PullRequestRepository } from "./pull-request.repository.js";
import type { LinkPullRequestInput, UnlinkPullRequestInput } from "./pull-request.shapes.js";
import type { LinkOptions, LinkResult } from "./link-options.js";
import type { GitHubPullRequestsTable } from "./pull-request.table.js";
import { resolveTask, type TaskRef } from "./task-ref.js";

const taskLink = (taskId: string) => `task://${taskId}`;
/** Cached fields whose changes write no entry (D65 (4): title, review and checks; `gh_updated_at` only stamps a change). */
const UNLOGGED = new Set<string>(["title", "review_decision", "checks", "gh_updated_at"]);
const LISTED = "get_task lists the task's pull_requests.";
/** How many times `link` runs its transaction while the task's space's repo row keeps being replaced. */
const LINK_ATTEMPTS = 3;

/** `link`'s transaction missed the task's space's row, replaced by the same repo: roll back and run it again. */
class RelockNeeded extends Error {}

/** The cached fields a GitHub PR sets; a row whose fields all match is unchanged. */
const CACHED = ["repo_id", "owner", "name", "url", "title", "body_refs", "state", "draft", "head_branch", "base_branch", "author", "review_decision", "checks", "merged_at", "closed_at", "gh_updated_at"] as const;

/**
 * Pull requests and their links to tasks (docs/suite/github.md §5, decisions.md D65). The cache is
 * written from GitHub by `upsertFromGitHub` (sync, GH-7, and linking by hand), which also recomputes
 * the PR's auto links from the refs it names (`pr-matching.ts`); `link` and `unlink` are the manual
 * side. Tasks and spaces are reached through their `task://` and `space://` links, so github-core
 * never imports tasker-core (D62).
 *
 * Links are never deleted: unlinking leaves a tombstone (`removed = 'unlinked'`) that sync doesn't
 * re-link, and an auto link whose ref leaves the PR is `dropped`, live again if the ref returns; only
 * live links are read as a task's PRs. Each link change, and each change of a linked PR's automation
 * state (ready for review, merged, closed, reopened), is logged once per linked task, with the task's
 * `task://tsk_...` link as subject, placed in its history by `subjectActivity` (Tasker's), and the
 * PR's stable `github-pr://` link in `changes`.
 */
export class PullRequestService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: PullRequestRepository,
    private readonly spaceRepos: SpaceRepoRepository,
    private readonly clients: GitHubClients,
    private readonly links: LinkRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly subjectActivity: SubjectActivityPort | undefined,
  ) {}

  /**
   * Writes a PR as GitHub has it into the cache and recomputes its auto links, in one transaction.
   * Idempotent: the same PR again changes nothing and logs nothing (`changed: false`). A PR whose
   * cache and auto links would stay as they are is answered from reads first, with no transaction,
   * so a sync pass listing unchanged PRs writes nothing; any other takes the locks below.
   */
  async upsertFromGitHub(pr: GitHubPullRequest): Promise<UpsertedPullRequest> {
    // Not atomic with the write below, and needn't be: when it finds nothing to do, nothing is written;
    // otherwise the locked transaction works it out again.
    const cached = await this.rows.byRepoNumber(this.db, pr.repo_id, pr.number);
    if (cached && !(await this.wouldWrite(cached, pr))) return { pull_request: pullRequestDto(cached), changed: false };
    return this.db.transaction().execute(async (trx) => {
      // Lock the repo rows of the spaces that have the PR's repo, so none of them loses it before the
      // auto links into it commit (GH-17).
      const spaces = await this.spaceRepos.lockSpacesOfRepo(trx, pr.repo_id);
      const { row, changed } = await this.upsert(trx, pr, spaces);
      return { pull_request: pullRequestDto(row), changed };
    });
  }

  /** A task's live linked PRs, in PR number order. */
  async forTask(task: string): Promise<TaskPullRequestView[]> {
    const t = await resolveTask(this.links, this.db, task);
    return (await this.rows.liveForTasks(this.db, [t.id])).map((l) => taskPullRequestView(l.pr, l.source));
  }

  /**
   * Links a PR to a task by hand: a PR of the task's space repo, by number, `owner/repo#N`, URL or
   * `github-pr://` link. Fetches it from GitHub once (so the cache is fresh, and its auto links are
   * recomputed), then makes the link live as `manual`, clearing a tombstone or turning an auto link
   * into a manual one (sync never drops those); a PR already linked by hand is left as it is. VALIDATION when the space has no repo, GitHub isn't connected or the PR is in
   * another repo (the repo is checked again in the link's transaction, as it may change during the fetch, and its row stays locked until the link commits, with those of the other spaces sharing the repo); NOT_FOUND when GitHub has no such PR; CONFLICT
   * when the repo row kept changing during the link (Postgres only; linking again works).
   * `options.backfill` is GH-9's backfill from `metadata.pr` (`link-options.ts`).
   */
  async link(input: LinkPullRequestInput, options: LinkOptions = {}): Promise<LinkResult> {
    const task = await resolveTask(this.links, this.db, input.task);
    const repo = await this.spaceRepos.get(this.db, task.spaceId);
    if (!repo) throw noRepo(task);
    const ref = parsePullRequestRef(input.pull_request);
    let wanted: { owner: string; name: string; number: number };
    if ("id" in ref) {
      const cached = await this.rows.byId(this.db, ref.id);
      if (!cached) throw notFound(`Pull request "${shownRef(ref)}"`, `Give ${PULL_REQUEST_FORMS}.`);
      wanted = { owner: cached.owner, name: cached.name, number: cached.number };
    } else {
      wanted = { owner: ref.owner ?? repo.owner, name: ref.name ?? repo.name, number: ref.number };
    }
    const full = `${wanted.owner}/${wanted.name}#${wanted.number}`;
    const api = await this.clients.client(this.db);
    let pr: GitHubPullRequest;
    try {
      pr = (await api.pullRequest({ owner: wanted.owner, name: wanted.name }, wanted.number)).data;
    } catch (err) {
      if (err instanceof GitHubApiError && err.reason === "not_found") {
        // Read again: the repo may have changed during the fetch, and the hint names the current one.
        const now = await this.spaceRepos.get(this.db, task.spaceId);
        if (!now) throw noRepo(task);
        throw notFound(`Pull request ${full} on GitHub`, `Check the number; ${task.spaceKey}'s repo is ${now.owner}/${now.name}. If the repository is private, the connection's token needs read access to it.`);
      }
      throw err;
    }
    if (pr.repo_id !== repo.repo_id) throw otherRepo(pr, task, repo);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.linkLocked(task, pr, options);
      } catch (err) {
        if (!(err instanceof RelockNeeded)) throw err;
        if (attempt === LINK_ATTEMPTS) {
          throw new ScaffoldError("CONFLICT", `${task.spaceKey}'s GitHub repo kept changing while ${task.ref} was being linked.`, "Link the pull request again.");
        }
      }
    }
  }

  /**
   * `link`'s transaction. The repo may have been cleared or changed while GitHub was asked: the repo
   * rows of every space that has the PR's repo are locked, in space id order, so a clear or set can't
   * commit under the link (GH-16) and the link's auto links go only into spaces that keep the repo
   * (GH-17). Throws `RelockNeeded`, rolling back, when the task's space's row was replaced by the same
   * repo while its lock waited (a clear, then a set): `link` runs it again, whose `lockSpacesOfRepo`
   * then reads the new row. Locking that row here instead would take it after a higher space id's,
   * and a sync upsert taking the new row and then that one could deadlock with it on Postgres.
   */
  private async linkLocked(task: TaskRef, pr: GitHubPullRequest, options: LinkOptions): Promise<LinkResult> {
    return this.db.transaction().execute(async (trx) => {
      const spaces = await this.spaceRepos.lockSpacesOfRepo(trx, pr.repo_id);
      if (!spaces.includes(task.spaceId)) {
        const current = await this.spaceRepos.get(trx, task.spaceId);
        if (!current) throw noRepo(task);
        if (pr.repo_id !== current.repo_id) throw otherRepo(pr, task, current);
        throw new RelockNeeded();
      }
      // The upsert leaves this task's link to us, so one action makes one entry.
      const { row, madeLive } = await this.upsert(trx, pr, spaces, task.id);
      // The backfill's links start handled, and so do the auto links its fetch made to a merged or closed PR (github.md §7).
      const settled = options.backfill ? automationState(row) : null;
      for (const t of settled === "merged" || settled === "closed" ? madeLive : []) await this.rows.updateLink(trx, t, row.id, { acted_state: settled });
      const uri = stablePrLink(row.id);
      const done = { task: task.ref, pull_request: taskPullRequestView(row, "manual") };
      const link = await this.rows.link(trx, task.id, row.id);
      const now = this.clock.now();
      const linked = { source: "manual" as const, removed: null, linked_by: this.scope.actor.id, linked_at: now };
      if (link?.removed === null) {
        // The backfill leaves a live link as it is, as it skips one it sees before the fetch.
        if (options.backfill) return { ...done, left: "already_linked" };
        if (link.source === "manual") return done;
        // A live auto link becomes manual, so sync never drops a link someone asked for (D65 (3)).
        await this.rows.updateLink(trx, task.id, row.id, linked);
        await this.log(trx, task.id, "github_pr_link_made_manual", manualFromAutoSummary(this.scope.who, row.number, task.ref), { source: ["auto", "manual"], pull_request: [uri, uri] });
        return done;
      }
      // Nor does it revive a tombstone (one unlinked by hand during its fetch).
      if (options.backfill && link?.removed === "unlinked") return { ...done, left: "unlinked" };
      const made = settled ? { ...linked, acted_state: settled } : linked;
      if (link) await this.rows.updateLink(trx, task.id, row.id, made);
      // A concurrent write may have linked it first: then make that link this one.
      else if (!(await this.rows.insertLink(trx, { task_id: task.id, pull_request_id: row.id, ...linked, acted_state: settled }))) await this.rows.updateLink(trx, task.id, row.id, made);
      const summary = options.backfill ? backfillLinkSummary(this.scope.who, row.number, task.ref) : manualLinkSummary(this.scope.who, row.number, task.ref);
      await this.log(trx, task.id, "github_pr_linked", summary, { pull_request: [null, uri] });
      return done;
    });
  }

  /**
   * Unlinks a PR from a task: the link stays as a tombstone (`unlinked`), so sync doesn't link it
   * again; linking it by hand does. Reads only the cache, so it works without a connection.
   * NOT_FOUND when the task has no live link to that PR.
   */
  async unlink(input: UnlinkPullRequestInput): Promise<UnlinkedPullRequestDTO> {
    const ref = parsePullRequestRef(input.pull_request);
    return this.db.transaction().execute(async (trx) => {
      const task = await resolveTask(this.links, trx, input.task);
      const live = await this.rows.liveForTasks(trx, [task.id]);
      const found = live.filter((l) => matches(l.pr, ref));
      if (found.length > 1) {
        throw new ScaffoldError("VALIDATION", `${task.ref} has more than one linked pull request numbered ${shownRef(ref)}.`, `Name the repository too, e.g. "${found[0]!.pr.owner}/${found[0]!.pr.name}#${found[0]!.pr.number}".`);
      }
      const link = found[0];
      if (!link) throw notFound(`A pull request ${shownRef(ref)} linked to ${task.ref}`, LISTED);
      await this.rows.updateLink(trx, task.id, link.pr.id, { removed: "unlinked" });
      await this.log(trx, task.id, "github_pr_unlinked", unlinkSummary(this.scope.who, link.pr.number, task.ref), { pull_request: [stablePrLink(link.pr.id), null] });
      return { task: task.ref, unlinked: taskPullRequestView(link.pr, link.source) };
    });
  }

  /**
   * The cache write and auto-link recompute, on the caller's transaction: the row is inserted or
   * updated (or left alone when nothing changed), the auto links follow the refs the PR names now,
   * and a change of its automation state is logged for every live link that wasn't just made.
   * `spaces` are the spaces whose repo rows the caller locked (`lockSpacesOfRepo`): auto links go
   * only into those, and are dropped only there.
   */
  private async upsert(trx: Db, pr: GitHubPullRequest, spaces: readonly string[], linkingByHand?: string): Promise<{ row: GitHubPullRequestsTable; changed: boolean; madeLive: Set<string> }> {
    let before = await this.rows.byRepoNumber(trx, pr.repo_id, pr.number);
    const fields = cachedFields(pr);
    let row: GitHubPullRequestsTable | undefined;
    let changed = false;
    if (!before) {
      const fresh = { id: this.ids.newId("ghp"), ...fields, synced_at: this.clock.now() };
      // A concurrent write (a manual link racing a sync) may have cached it first: then update that row.
      if (await this.rows.insert(trx, fresh)) {
        row = fresh;
        changed = true;
      } else before = await this.rows.byRepoNumber(trx, pr.repo_id, pr.number);
    }
    // An older snapshot than the cached one (a sync page fetched before a link's fresh read) leaves
    // the row alone: writing it would revert the PR and log transitions that never happened.
    const stale = before !== undefined && isStale(before, pr);
    if (before) {
      const old = before;
      const differs = CACHED.filter((c) => old[c] !== fields[c]);
      if (!stale && differs.length) {
        row = { ...old, ...fields, synced_at: this.clock.now() };
        await this.rows.update(trx, row);
        await this.logCacheChange(trx, row, old, differs);
        changed = true;
      } else row = old;
    } else if (row) await this.logCacheChange(trx, row, null, []);
    if (!row) {
      throw new ScaffoldError("CONFLICT", `Pull request ${pr.owner}/${pr.name}#${pr.number} changed while it was being stored.`, "Another write stored it at the same moment; retry the call.");
    }

    const madeLive = await this.recomputeAutoLinks(trx, row, spaces, linkingByHand);
    if (madeLive.changed) changed = true;

    if (before && !stale) {
      const summary = transitionSummary(row.number, automationState(before), automationState(row));
      if (summary) {
        const live = (await this.rows.linksOfPr(trx, row.id)).filter((l) => l.removed === null && !madeLive.tasks.has(l.task_id));
        const existing = await this.existingTasks(trx, live.map((l) => l.task_id));
        for (const l of live) {
          if (!existing.has(l.task_id)) continue;
          await this.log(trx, l.task_id, "github_pr_state_changed", summary, { state: [automationState(before), automationState(row)], pull_request: [stablePrLink(row.id), stablePrLink(row.id)] });
        }
      }
    }
    return { row, changed, madeLive: madeLive.tasks };
  }

  /**
   * Makes the PR's auto links follow the refs it names now (in the keys of the non-archived spaces
   * that have its repo, among `spaces`, the ones whose repo rows are locked): a new ref links its task, a returning one makes its dropped link live again,
   * a tombstone stays, and an auto link whose ref is gone is dropped (only while its task's space is
   * one of those, so archiving a space or clearing its repo leaves its links be). Manual links aren't touched.
   * `linkingByHand` is a task `link` is about to link: it isn't linked or revived here.
   * Returns the tasks it made live (their link entry stands for any state change) and whether anything changed.
   */
  private async recomputeAutoLinks(trx: Db, row: GitHubPullRequestsTable, spaces: readonly string[], linkingByHand?: string): Promise<{ tasks: Set<string>; changed: boolean }> {
    const plan = await this.planAutoLinks(trx, row, spaces, linkingByHand);
    const madeLive = new Set<string>();
    let changed = false;
    const now = this.clock.now();
    const pr = stablePrLink(row.id);

    for (const { taskId, ref, source, revive } of plan.link) {
      if (revive) await this.rows.updateLink(trx, taskId, row.id, { source: "auto", removed: null, linked_by: this.scope.actor.id, linked_at: now });
      else if (!(await this.rows.insertLink(trx, { task_id: taskId, pull_request_id: row.id, source: "auto", removed: null, linked_by: this.scope.actor.id, linked_at: now, acted_state: null }))) continue;
      await this.log(trx, taskId, "github_pr_linked", autoLinkedSummary(row.number, ref, source), { pull_request: [null, pr] });
      madeLive.add(taskId);
      changed = true;
    }
    for (const { taskId, ref } of plan.drop) {
      await this.rows.updateLink(trx, taskId, row.id, { removed: "dropped" });
      await this.log(trx, taskId, "github_pr_dropped", droppedSummary(row.number, ref), { pull_request: [pr, null] });
      changed = true;
    }
    return { tasks: madeLive, changed };
  }

  /**
   * What `recomputeAutoLinks` would do, from reads only: the tasks to link (new, or `revive` a
   * dropped link) and the live auto links to drop.
   */
  private async planAutoLinks(db: Db, row: GitHubPullRequestsTable, spaces: readonly string[], linkingByHand?: string): Promise<AutoLinkPlan> {
    const keys = await this.liveKeys(db, spaces);
    const refs = matchRefs({ head_branch: row.head_branch, title: row.title, body_refs: JSON.parse(row.body_refs) as string[] }, keys);
    const matched = await this.tasksOf(db, refs);
    const links = new Map((await this.rows.linksOfPr(db, row.id)).map((l) => [l.task_id, l]));
    const plan: AutoLinkPlan = { link: [], drop: [] };

    for (const [taskId, { ref, source }] of matched) {
      const link = links.get(taskId);
      if (link && (link.removed === null || link.removed === "unlinked")) continue;
      // The task being linked by hand gets its link from `link`, not as an auto one.
      if (taskId === linkingByHand) continue;
      plan.link.push({ taskId, ref, source, revive: link !== undefined });
    }

    // Dropped only when the ref could still match and doesn't: a task whose space was archived, lost
    // the repo or no longer exists keeps its link as it was, since the PR's text didn't change.
    const unmatched = [...links.values()].filter((l) => l.source === "auto" && l.removed === null && !matched.has(l.task_id));
    const existing = await this.existingTasks(db, unmatched.map((l) => l.task_id));
    const live = new Set(keys);
    for (const l of unmatched) {
      const task = existing.get(l.task_id);
      if (!task || !live.has(task.slice(0, task.lastIndexOf("-")))) continue;
      plan.drop.push({ taskId: l.task_id, ref: task });
    }
    return plan;
  }

  /**
   * Whether `upsertFromGitHub` would write anything for this PR, from unlocked reads: a newer
   * snapshot whose cached fields differ, or an auto link to make or drop in the spaces that have the
   * repo now.
   */
  private async wouldWrite(cached: GitHubPullRequestsTable, pr: GitHubPullRequest): Promise<boolean> {
    if (!isStale(cached, pr)) {
      const fields = cachedFields(pr);
      if (CACHED.some((c) => cached[c] !== fields[c])) return true;
    }
    const plan = await this.planAutoLinks(this.db, cached, await this.spaceRepos.spacesOfRepo(this.db, pr.repo_id));
    return plan.link.length > 0 || plan.drop.length > 0;
  }

  /**
   * The cache's own entry, with the PR as subject (no task's history): a PR first cached, or a change
   * of what it stores other than its title, review decision and checks, which D65 (4) leaves unlogged
   * (and `gh_updated_at`, which only stamps a change). State changes are also logged in each linked
   * task's history; this entry keeps them for a PR no task links.
   */
  private async logCacheChange(trx: Db, row: GitHubPullRequestsTable, before: GitHubPullRequestsTable | null, differs: readonly (typeof CACHED)[number][]) {
    const pr = `${row.owner}/${row.name}#${row.number}`;
    if (!before) {
      await this.activity.log(trx, { subject: stablePrLink(row.id), action: "github_pr_cached", summary: `PR ${pr} ("${row.title}") cached from GitHub`, changes: { state: [null, automationState(row)] } });
      return;
    }
    const logged = differs.filter((c) => !UNLOGGED.has(c));
    if (!logged.length) return;
    const changes = Object.fromEntries(logged.map((c) => [c, [before[c], row[c]] as [unknown, unknown]]));
    await this.activity.log(trx, { subject: stablePrLink(row.id), action: "github_pr_updated", summary: `PR ${pr} updated from GitHub: ${logged.map((c) => c.replace(/_/g, " ")).join(", ")}`, changes });
  }

  /** The keys of the non-archived spaces among these (the locked spaces that have the PR's repo), through their `space://` links. */
  private async liveKeys(trx: Db, spaceIds: readonly string[]): Promise<string[]> {
    const uris = spaceIds.map((id) => `space://${id}`);
    if (!uris.length) return [];
    const spaces = await this.links.describe(uris, trx);
    return [...spaces.values()].filter((d) => d.exists && !d.archived && d.readable).map((d) => d.readable!.slice("space://".length));
  }

  /** Matched refs to the tasks they name (task id to ref and source), through `task://`; refs to no task are dropped. */
  private async tasksOf(trx: Db, refs: readonly MatchedRef[]): Promise<Map<string, { ref: string; source: MatchedRef["source"] }>> {
    const out = new Map<string, { ref: string; source: MatchedRef["source"] }>();
    if (!refs.length) return out;
    const found = await this.links.describe(refs.map((r) => `task://${r.ref}`), trx);
    for (const r of refs) {
      const d = found.get(`task://${r.ref}`);
      if (d?.exists && d.stable && d.readable) {
        const id = d.stable.slice("task://".length);
        if (!out.has(id)) out.set(id, { ref: d.readable.slice("task://".length), source: r.source });
      }
    }
    return out;
  }

  /** The tasks that still exist among these ids, with their refs; a deleted task gets no entry. */
  private async existingTasks(trx: Db, taskIds: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!taskIds.length) return out;
    const found = await this.links.describe(taskIds.map(taskLink), trx);
    for (const id of taskIds) {
      const d = found.get(taskLink(id));
      if (d?.exists && d.readable) out.set(id, d.readable.slice("task://".length));
    }
    return out;
  }

  /** One entry in a task's history: the task's link as subject, placed by the task's module. */
  private async log(trx: Db, taskId: string, action: string, summary: string, changes: Record<string, [unknown, unknown]>) {
    const subject = taskLink(taskId);
    await this.activity.log(trx, { ...(await this.subjectActivity?.columns(trx, subject)), subject, action, summary, changes });
  }
}

/** What a recompute of a PR's auto links would change (`planAutoLinks`). */
interface AutoLinkPlan {
  link: { taskId: string; ref: string; source: MatchedRef["source"]; revive: boolean }[];
  drop: { taskId: string; ref: string }[];
}

/** The cached fields a PR from GitHub sets. */
function cachedFields(pr: GitHubPullRequest): Omit<GitHubPullRequestsTable, "id" | "synced_at"> {
  return {
    repo_id: pr.repo_id,
    owner: pr.owner,
    name: pr.name,
    number: pr.number,
    url: pr.url,
    title: pr.title,
    body_refs: JSON.stringify(bodyRefs(pr.body)),
    state: pr.state,
    draft: pr.draft ? 1 : 0,
    head_branch: pr.head_branch,
    base_branch: pr.base_branch,
    author: pr.author,
    review_decision: pr.review_decision,
    checks: pr.checks,
    merged_at: pr.merged_at,
    closed_at: pr.closed_at,
    gh_updated_at: pr.updated_at,
  };
}

/** An older snapshot than the cached one (a sync page fetched before a link's fresh read): it doesn't overwrite the row. */
function isStale(cached: GitHubPullRequestsTable, pr: GitHubPullRequest): boolean {
  return Date.parse(pr.updated_at) < Date.parse(cached.gh_updated_at);
}

/** The refusal for a task whose space has no repo (checked before the GitHub fetch and again in the link's transaction). */
function noRepo(task: { ref: string; spaceKey: string }): ScaffoldError {
  return new ScaffoldError(
    "VALIDATION",
    `${task.ref}'s space ${task.spaceKey} has no GitHub repository, so its tasks can't be linked to pull requests.`,
    `An admin sets the space's repo first (Space settings, or \`scaffold-admin github repo set ${task.spaceKey} <owner/name>\`).`,
  );
}

/** The refusal for a PR outside the space's repo (checked before the GitHub fetch and again in the link's transaction). */
function otherRepo(pr: GitHubPullRequest, task: { spaceKey: string }, repo: { owner: string; name: string }): ScaffoldError {
  return new ScaffoldError(
    "VALIDATION",
    `${pr.owner}/${pr.name}#${pr.number} isn't in ${task.spaceKey}'s repository ${repo.owner}/${repo.name}.`,
    `A task links only pull requests of its space's repo; give a PR of ${repo.owner}/${repo.name}.`,
  );
}

/** Whether a cached PR is the one a ref names (number alone: any repo; owner/name: GitHub's spelling, any case). */
function matches(pr: GitHubPullRequestsTable, ref: PullRequestRef): boolean {
  if ("id" in ref) return pr.id === ref.id;
  if (pr.number !== ref.number) return false;
  return ref.owner === null || (pr.owner.toLowerCase() === ref.owner.toLowerCase() && pr.name.toLowerCase() === ref.name!.toLowerCase());
}

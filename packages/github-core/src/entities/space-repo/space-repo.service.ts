import { ScaffoldError, requireAdmin, type ActivityLogger, type ActorScope, type Clock, type LinkRegistry } from "@scaffold/platform-core";
import { GitHubApiError } from "../../api/github-api-error.js";
import type { GitHubRepo } from "../../api/github-api.types.js";
import type { Db } from "../../shared/db.js";
import { CONNECT_CLI } from "../connection/connection-token.js";
import type { GitHubClients } from "../connection/github-clients.js";
import { parseRepoName, repoUrl, type RepoName } from "./repo-name.js";
import type { ClearedSpaceRepoDTO, SpaceRepoDTO } from "./space-repo.dto.js";
import type { RepoSyncRepository } from "../sync/repo-sync.repository.js";
import type { SpaceRepoRepository } from "./space-repo.repository.js";
import type { SetSpaceRepoInput } from "./space-repo.shapes.js";
import type { GitHubSpaceReposTable } from "./space-repo.table.js";
import { resolveSpace, type SpaceRef } from "./space-ref.js";

const SET_CLI = "scaffold-admin github repo set <SPACE> <owner/name>";
const CLEAR_CLI = "scaffold-admin github repo clear <SPACE>";

/**
 * The repository a space works against (docs/suite/github.md §4, decisions.md D64): one per space,
 * and several spaces may share one. Anyone signed in reads it; setting and clearing are admin-only
 * (D48). Setting checks the repo through the instance's connection and stores GitHub's id, canonical
 * `owner/name` and default branch. The space is reached through its `space://` link, so github-core
 * never imports tasker-core (D62). Archiving a space keeps its repo; disconnecting GitHub keeps it too.
 */
export class SpaceRepoService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: SpaceRepoRepository,
    private readonly clients: GitHubClients,
    private readonly links: LinkRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly syncRows: RepoSyncRepository,
  ) {}

  /** A space's repo; every field but `space` is null when it has none. */
  async get(space: string): Promise<SpaceRepoDTO> {
    const s = await resolveSpace(this.links, this.db, space);
    return toDto(s, (await this.rows.get(this.db, s.id)) ?? null);
  }

  /**
   * Sets (or changes) a space's repo after GitHub confirms the connection's token can read it.
   * VALIDATION, each with its own hint, when GitHub isn't connected (or its token is locked or
   * expired), the repo doesn't exist or the token can't see it, or the token is refused. GitHub
   * unreachable or rate-limited is BLOCKED. Setting the repo it already has changes nothing.
   */
  async set(space: string, input: SetSpaceRepoInput): Promise<SpaceRepoDTO> {
    requireAdmin(this.scope, "Setting a space's GitHub repo", SET_CLI);
    const s = await resolveSpace(this.links, this.db, space);
    const wanted = parseRepoName(input.repo);
    const repo = await this.lookUp(wanted);
    return this.db.transaction().execute(async (trx) => {
      const before = await this.rows.get(trx, s.id);
      if (before && before.repo_id === repo.id && before.owner === repo.owner && before.name === repo.name && before.default_branch === repo.default_branch) {
        return toDto(s, before);
      }
      const row: GitHubSpaceReposTable = {
        space_id: s.id,
        repo_id: repo.id,
        owner: repo.owner,
        name: repo.name,
        default_branch: repo.default_branch,
        set_by: this.scope.actor.id,
        set_at: this.clock.now(),
      };
      await this.rows.put(trx, row);
      // The repo's sync row (GH-7), created here and again before each lease, ignoring a conflict. A
      // space newly on the repo makes its next pass a first pass again, so open PRs that already
      // name the space's tasks link (another space sharing the repo may have moved its cursor long ago).
      await this.syncRows.ensure(trx, repo.id);
      if (before?.repo_id !== repo.id) await this.syncRows.rewind(trx, repo.id);
      const to = `${repo.owner}/${repo.name}`;
      const from = before ? `${before.owner}/${before.name}` : null;
      const changes: Record<string, [unknown, unknown]> = {};
      if (from !== to) changes.github_repo = [from, to];
      if (before && before.repo_id !== repo.id) changes.repo_id = [before.repo_id, repo.id];
      if (before?.default_branch !== repo.default_branch) changes.default_branch = [before?.default_branch ?? null, repo.default_branch];
      let summary: string;
      if (!before) summary = `${this.scope.who} set ${s.key}'s GitHub repo to ${to}`;
      else if (before.repo_id !== repo.id) {
        // Another repository; under the same name, the old one was deleted (or renamed away) and a new one took its name.
        summary =
          from === to
            ? `${this.scope.who} set ${s.key}'s GitHub repo to ${to}, a new repository under the name of the one it had (GitHub id ${before.repo_id} -> ${repo.id})`
            : `${this.scope.who} changed ${s.key}'s GitHub repo from ${from} to ${to}`;
      }
      else {
        // The same repository, renamed or with another default branch on GitHub since it was set.
        const what = [from !== to ? `was ${from}` : null, changes.default_branch ? `default branch ${before.default_branch} -> ${repo.default_branch}` : null].filter(Boolean).join("; ");
        summary = `${this.scope.who} refreshed ${s.key}'s GitHub repo ${to} (${what})`;
      }
      await this.activity.log(trx, { space_id: s.id, subject: `space://${s.id}`, action: "github_repo_set", summary, changes });
      return toDto(s, row);
    });
  }

  /** Clears a space's repo; `cleared` names the repo removed, null when the space had none (then nothing changes). */
  async clear(space: string): Promise<ClearedSpaceRepoDTO> {
    requireAdmin(this.scope, "Clearing a space's GitHub repo", CLEAR_CLI);
    const s = await resolveSpace(this.links, this.db, space);
    return this.db.transaction().execute(async (trx) => {
      const before = await this.rows.get(trx, s.id);
      if (!before || !(await this.rows.delete(trx, s.id))) return { ...toDto(s, null), cleared: null };
      const from = `${before.owner}/${before.name}`;
      await this.activity.log(trx, {
        space_id: s.id,
        subject: `space://${s.id}`,
        action: "github_repo_cleared",
        summary: `${this.scope.who} cleared ${s.key}'s GitHub repo (was ${from})`,
        changes: { github_repo: [from, null] },
      });
      return { ...toDto(s, null), cleared: from };
    });
  }

  /** The repo as GitHub has it, read through the connection; GitHub's failures re-worded for setting a repo. */
  private async lookUp({ owner, name }: RepoName): Promise<GitHubRepo> {
    const api = await this.clients.client(this.db);
    const full = `${owner}/${name}`;
    try {
      return (await api.repo(owner, name)).data;
    } catch (err) {
      if (!(err instanceof GitHubApiError)) throw err;
      if (err.reason === "not_found") {
        throw new ScaffoldError(
          "VALIDATION",
          `GitHub has no repository ${full} that the connection's token can see.`,
          `Check the spelling (owner/name as on GitHub). If the repository is private, give the token read access to it (a fine-grained token: add it under Repository access), or reconnect GitHub with a token that has it (\`${CONNECT_CLI}\`).`,
          { reason: err.reason },
        );
      }
      if (err.reason === "forbidden") {
        throw new ScaffoldError(
          "VALIDATION",
          `The connection's token may not read ${full}: ${err.message}`,
          `Give the token read access to ${full} (Metadata, Pull requests, Commit statuses and Contents: read), or reconnect GitHub with a token that has it (\`${CONNECT_CLI}\`).`,
          { reason: err.reason },
        );
      }
      if (err.reason === "unauthorized") {
        throw new ScaffoldError("VALIDATION", `GitHub refused the connection's token: ${err.message}`, `It may be revoked or expired; an admin reconnects GitHub with a new token (\`${CONNECT_CLI}\`).`, { reason: err.reason });
      }
      throw err;
    }
  }
}

function toDto(space: SpaceRef, row: GitHubSpaceReposTable | null): SpaceRepoDTO {
  return {
    space: space.key,
    repo: row ? `${row.owner}/${row.name}` : null,
    url: row ? repoUrl(row.owner, row.name) : null,
    repo_id: row?.repo_id ?? null,
    default_branch: row?.default_branch ?? null,
    set_by: row?.set_by ?? null,
    set_at: row?.set_at ?? null,
  };
}

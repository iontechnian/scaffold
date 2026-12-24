import { ScaffoldError, requireAdmin, requireOwnHuman, SecretBox, type ActivityLogger, type ActorScope, type Clock } from "@scaffold/platform-core";
import { GitHubApiError } from "../../api/github-api-error.js";
import type { GitHubApiFactory } from "../../api/github-api.port.js";
import type { Db } from "../../shared/db.js";
import { connectionState } from "./connection-state.js";
import { CONNECT_CLI, CONNECTION_ID, CONNECTION_TOKEN_PURPOSE } from "./connection-token.js";
import type { GitHubConnectionDTO, GitHubConnectionSummaryDTO } from "./connection.dto.js";
import type { ConnectionRepository } from "./connection.repository.js";
import type { ConnectGitHubInput } from "./connection.shapes.js";
import type { GitHubConnectionTable } from "./connection.table.js";
import type { SecretKeyState } from "./secret-key-state.js";
import type { RepoSyncStatusDTO } from "../sync/repo-sync.dto.js";

/** What the connection needs of sync (`PullRequestSync`): each live repo's state, and forgetting the old token's rate limits. */
export interface RepoSyncStatuses {
  statuses(): Promise<RepoSyncStatusDTO[]>;
  clearRateLimits(db: Db): Promise<void>;
}

const NOT_CONNECTED: GitHubConnectionDTO = {
  connected: false,
  status: null,
  status_reason: null,
  login: null,
  token_last4: null,
  scopes: null,
  expires_at: null,
  connected_by: null,
  connected_at: null,
  verified_at: null,
};

/** Where a person connects instead, for `requireOwnHuman`'s refusal (agents and personas, as for tokens, D50). */
const HUMANS_ONLY_HINT = `A human admin connects GitHub with \`${CONNECT_CLI}\` (their own token, read from stdin) or PUT /api/github/connection, so the token never passes through an agent.`;

/**
 * The instance's GitHub connection (docs/suite/github.md §3, decisions.md D63): connect with a token
 * (verified with GitHub, then stored sealed under `SCAFFOLD_SECRET_KEY`), read its status, disconnect.
 * Changes are for human admins on their own connection: `requireAdmin` (D48), and agents and persona
 * connections are refused as for access tokens (D50), so the token never passes through an agent's
 * transcript. Nothing here returns, logs or throws the token; only its last four characters are kept
 * in the clear.
 */
export class ConnectionService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: ConnectionRepository,
    private readonly api: GitHubApiFactory,
    private readonly secretKey: () => SecretKeyState,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly sync: RepoSyncStatuses,
  ) {}

  /** The connection: in full, with each repo's sync state (`repos`, GH-7), for an admin; only `connected` and `login` for a member. */
  async status(): Promise<GitHubConnectionDTO | GitHubConnectionSummaryDTO> {
    const row = await this.rows.get(this.db);
    if (this.scope.role !== "admin") return { connected: !!row, login: row?.login ?? null };
    return { ...(row ? this.toDto(row) : NOT_CONNECTED), repos: await this.sync.statuses() };
  }

  /**
   * Connects (or reconnects) the instance: checks the key, asks GitHub who the token belongs to, and
   * only then stores it sealed, replacing an earlier token. A token GitHub refuses is VALIDATION with
   * GitHub's reason; GitHub unreachable or rate-limited is BLOCKED, and nothing is stored either way.
   */
  async connect(input: ConnectGitHubInput): Promise<GitHubConnectionDTO> {
    requireOwnHuman(this.scope, "Connecting GitHub", HUMANS_ONLY_HINT);
    requireAdmin(this.scope, "Connecting GitHub", CONNECT_CLI);
    const token = input.token.trim();
    if (!token || /\s/.test(token)) {
      throw new ScaffoldError("VALIDATION", "The GitHub token is empty or contains spaces.", "Paste the whole token GitHub showed when you created it (it starts with github_pat_ or ghp_).");
    }
    const key = this.secretKey();
    if (!key.box) throw key.error ?? SecretBox.missingKey("Connecting GitHub");
    const box = key.box;

    let viewer;
    try {
      viewer = (await this.api(token).viewer()).data;
    } catch (err) {
      // Only GitHub being unreachable or rate-limited passes through (BLOCKED, try again later); any
      // other failure of the viewer call is about the token, so it gets the connect hint, not the
      // repository-call hints GitHubApiError carries for not_found and invalid.
      if (!(err instanceof GitHubApiError) || err.code === "BLOCKED") throw err;
      const refused = err.reason === "unauthorized" || err.reason === "forbidden";
      throw new ScaffoldError(
        "VALIDATION",
        `${refused ? "GitHub refused the token" : "GitHub couldn't check the token"}: ${err.message}`,
        `${refused ? `${err.hint} ` : ""}Check that it is a GitHub personal access token that hasn't expired and has read access to the repositories (Metadata, Pull requests, Commit statuses, Contents), then connect again.`,
        { reason: err.reason },
      );
    }
    const now = this.clock.now();
    if (viewer.token_expires_at && viewer.token_expires_at <= now) {
      throw new ScaffoldError("VALIDATION", `The token expired at ${viewer.token_expires_at}.`, "Create a new token on GitHub and connect with it.");
    }

    const row: Omit<GitHubConnectionTable, "id"> = {
      token_sealed: box.seal(token, CONNECTION_TOKEN_PURPOSE),
      key_id: box.keyId,
      login: viewer.login,
      token_last4: token.slice(-4),
      scopes: viewer.scopes ? JSON.stringify(viewer.scopes) : null,
      expires_at: viewer.token_expires_at,
      connected_by: this.scope.actor.id,
      connected_at: now,
      verified_at: now,
    };
    await this.db.transaction().execute(async (trx) => {
      const before = await this.rows.get(trx);
      await this.rows.put(trx, row);
      // A new token has its own budget: repos waiting on the old one's rate limit sync again.
      await this.sync.clearRateLimits(trx);
      const was = before ? `reconnected GitHub as ${row.login}` : `connected GitHub as ${row.login}`;
      const replaced = before ? `; it replaces the token ending ${before.token_last4}${before.login !== row.login ? ` (${before.login})` : ""}` : "";
      await this.activity.log(trx, {
        action: before ? "github_reconnected" : "github_connected",
        summary: `${this.scope.who} ${was} (token ending ${row.token_last4}${row.expires_at ? `, expires ${row.expires_at.slice(0, 10)}` : ""})${replaced}`,
      });
    });
    return this.toDto({ id: CONNECTION_ID, ...row });
  }

  /** Removes the token. Space repos, cached pull requests and their links stay (github.md §3). */
  async disconnect(): Promise<GitHubConnectionDTO> {
    requireOwnHuman(this.scope, "Disconnecting GitHub", HUMANS_ONLY_HINT);
    requireAdmin(this.scope, "Disconnecting GitHub", "scaffold github disconnect");
    await this.db.transaction().execute(async (trx) => {
      const before = await this.rows.get(trx);
      if (!before || !(await this.rows.delete(trx))) {
        throw new ScaffoldError("CONFLICT", "GitHub isn't connected.", `Nothing to disconnect; connect with \`${CONNECT_CLI}\` (or PUT /api/github/connection).`);
      }
      await this.activity.log(trx, { action: "github_disconnected", summary: `${this.scope.who} disconnected GitHub (was ${before.login}, token ending ${before.token_last4})` });
    });
    return NOT_CONNECTED;
  }

  private toDto(row: GitHubConnectionTable): GitHubConnectionDTO {
    const state = connectionState(row, this.secretKey(), this.clock.now());
    return {
      connected: true,
      status: state.status,
      status_reason: state.reason,
      login: row.login,
      token_last4: row.token_last4,
      scopes: row.scopes ? (JSON.parse(row.scopes) as string[]) : null,
      expires_at: row.expires_at,
      connected_by: row.connected_by,
      connected_at: row.connected_at,
      verified_at: row.verified_at,
    };
  }

}

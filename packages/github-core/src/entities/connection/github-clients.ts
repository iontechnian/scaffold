import { ScaffoldError, type Clock } from "@scaffold/platform-core";
import type { GitHubApi, GitHubApiFactory } from "../../api/github-api.port.js";
import type { Db } from "../../shared/db.js";
import { connectionState } from "./connection-state.js";
import { CONNECT_CLI, CONNECTION_TOKEN_PURPOSE } from "./connection-token.js";
import type { ConnectionRepository } from "./connection.repository.js";
import type { SecretKeyState } from "./secret-key-state.js";

/**
 * The API client for the stored connection: the one place the token is decrypted (decisions.md
 * D63 (4)). It goes straight into the module's `GitHubApiFactory` and is never returned. Internal to
 * github-core (not exported from the package); the services that call GitHub (space repos, pull
 * requests, sync) take it through their constructors.
 */
export class GitHubClients {
  constructor(
    private readonly rows: ConnectionRepository,
    private readonly api: GitHubApiFactory,
    private readonly secretKey: () => SecretKeyState,
    private readonly clock: Clock,
  ) {}

  /** The client, or VALIDATION when GitHub isn't connected, or its token is locked or expired, with what to do. */
  async client(db: Db): Promise<GitHubApi> {
    const row = await this.rows.get(db);
    if (!row) {
      throw new ScaffoldError("VALIDATION", "GitHub isn't connected.", `An admin connects it first, with \`${CONNECT_CLI}\` on the server (or PUT /api/github/connection).`);
    }
    const key = this.secretKey();
    const state = connectionState(row, key, this.clock.now());
    if (state.status !== "ok" || !key.box) {
      throw new ScaffoldError("VALIDATION", `The GitHub connection is ${state.status}.`, state.reason ?? undefined, { status: state.status });
    }
    const hint = `The stored token is damaged; an admin reconnects GitHub (\`${CONNECT_CLI}\`).`;
    return this.api(key.box.open(row.token_sealed, CONNECTION_TOKEN_PURPOSE, hint));
  }
}

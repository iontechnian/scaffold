import { notFound, ScaffoldError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { requireAdmin } from "../../shared/permissions.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { ActorRepository } from "../actor/actor.repository.js";
import type { AccessTokenDTO } from "./token.dto.js";
import type { CreateAgentTokenInput } from "./token.input.js";
import type { TokenRepository } from "./token.repository.js";
import type { TokenService } from "./token.service.js";
import type { IssueTokenInput, ListAccessTokensInput } from "./token.shapes.js";

/**
 * Token management for the signed-in human (TASKER-7, decisions.md D50), behind the web app's
 * Access tokens screen. Any human lists and revokes their own tokens and those of agents working
 * for them, and creates an agent token for themselves; an admin also sees and revokes every token
 * and issues tokens for others. Agents, and humans acting through a persona, are refused, so an
 * agent token can't mint more tokens.
 */
export class TokenAccessService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly actors: ActorRepository,
    private readonly tokenRows: TokenRepository,
    private readonly tokens: TokenService,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
  ) {}

  /** The caller's tokens and their agents' (`all`: everyone's, admins only), newest first. */
  async listAccessTokens(input: ListAccessTokensInput = {}): Promise<AccessTokenDTO[]> {
    this.requireOwnHuman("Listing access tokens");
    if (input.all) requireAdmin(this.scope, "Listing everyone's access tokens", "scaffold-admin token list");
    const rows = await this.tokenRows.list(this.db, { includeRevoked: input.revoked });
    const visible = input.all ? rows : await this.mine(rows);
    return visible.reverse();
  }

  /** An agent token that works for the caller (`TokenService.createAgentToken`); the secret is returned once. */
  async createAgentToken(input: CreateAgentTokenInput): Promise<AccessTokenDTO & { token: string }> {
    this.requireOwnHuman("Creating an access token");
    return this.tokens.createAgentToken(input);
  }

  /** A token for anyone (admins only), as `scaffold-admin token create` issues it. */
  async issueToken(input: IssueTokenInput): Promise<AccessTokenDTO & { token: string }> {
    this.requireOwnHuman("Issuing an access token");
    return this.tokens.createToken({ actor: input.actor, kind: input.kind, role: input.role, display_name: input.display_name, label: input.label, owner: input.for });
  }

  /** Revoke one token: the caller's own or their agent's, or any token for an admin. */
  async revokeAccessToken(id: string): Promise<AccessTokenDTO> {
    this.requireOwnHuman("Revoking an access token");
    return this.db.transaction().execute(async (trx) => {
      const token = await this.tokenRows.get(trx, id);
      // Someone else's token reads as unknown to a member, so its id isn't confirmed.
      if (!token || (this.scope.role !== "admin" && (await this.mine([token], trx)).length === 0)) {
        throw notFound(`Access token "${id}"`, "List your tokens (GET /api/tokens, the Access tokens screen) to see their ids.");
      }
      if (token.revoked_at) throw new ScaffoldError("CONFLICT", `Access token ${id} was already revoked at ${token.revoked_at}.`, "Nothing to do; list tokens without `revoked` to see the active ones.");
      const ts = this.clock.now();
      await trx.updateTable("api_tokens").set({ revoked_at: ts }).where("id", "=", id).execute();
      const whose = token.actor === this.scope.actor.id ? "their own" : `${token.actor}'s`;
      await this.activity.log(trx, { action: "token_revoked", summary: `${this.scope.who} revoked ${whose} access token ${id}${token.label ? ` (${token.label})` : ""}` });
      return { ...token, revoked_at: ts };
    });
  }

  /** The tokens of the caller and of agents whose human (principal) is the caller. */
  private async mine(rows: AccessTokenDTO[], db: Db = this.db): Promise<AccessTokenDTO[]> {
    const me = this.scope.actor.id;
    const principals = new Map<string, string>();
    const out: AccessTokenDTO[] = [];
    for (const t of rows) {
      if (t.actor === me) out.push(t);
      else if (t.actor_kind === "agent") {
        let human = principals.get(t.actor);
        if (human === undefined) principals.set(t.actor, (human = await this.actors.principalOf(db, t.actor)));
        if (human === me) out.push(t);
      }
    }
    return out;
  }

  /** Only a human on their own connection manages tokens: not an agent, and not through a persona. */
  private requireOwnHuman(what: string) {
    const { actor, via } = this.scope;
    if (!via && actor.kind === "human") return;
    throw new ScaffoldError(
      "FORBIDDEN",
      `${what} is for people signed in as themselves; ${via ? `${via} is acting as ${actor.id}` : `${actor.id} is an agent`}.`,
      "A person manages tokens in the web app (Access tokens), including their agents' tokens; an admin can also use `scaffold-admin token` on the server.",
    );
  }
}

import { randomBytes } from "node:crypto";
import type { Clock } from "../../shared/clock.js";
import { invalid, notFound, ScaffoldError } from "../../shared/errors.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { Db } from "../../shared/db.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { normalizeActorId } from "../actor/actor-id.js";
import type { ActorKind } from "../actor/actor-kind.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { Actor } from "../actor/actor.dto.js";
import type { ActorRepository } from "../actor/actor.repository.js";
import { ROLES, toRole, type Role } from "../actor/role.js";
import { requireAdmin } from "../../shared/permissions.js";
import { hashToken } from "./token-hash.js";
import type { AccessTokenDTO } from "./token.dto.js";
import type { TokenRepository } from "./token.repository.js";
import type { CreateTokenInput } from "./token.input.js";
import type { CreateAgentTokenInput, CreateCliTokenInput } from "./token.shapes.js";

/** An authenticated bearer token: who it acts as and what it may do. */
export interface TokenIdentity {
  actor: Actor;
  role: Role;
}

/**
 * Access tokens (network deployments). Creating, listing and revoking them is admin-only
 * (decisions.md D48), except that a human may create an agent token for themselves
 * (`createAgentToken`). The admin CLI calls them; the web app reaches them through
 * `TokenAccessService` (decisions.md D50), and they are never exposed over MCP.
 */
export class TokenService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly actors: ActorRepository,
    private readonly tokenRows: TokenRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /**
   * Issue a bearer token that authenticates as `actor` (admin-only; `scaffold token create --issue`).
   * The secret is returned once; only its hash is stored. With `owner`, the token is an agent's that
   * works for that human, sharing its personas (decisions.md D48 (5)).
   */
  async createToken(input: CreateTokenInput): Promise<AccessTokenDTO & { token: string }> {
    requireAdmin(this.scope, "Issuing an access token", "scaffold token create <id> --issue");
    return this.issue(input, false);
  }

  /**
   * Issue an agent token that works for the calling human, e.g. Bob's Claude Code (decisions.md D48 (5)).
   * Any human may call it for themselves (the web app's Access tokens screen does, through `TokenAccessService`).
   * The agent must be new, or already one of the caller's; an `admin` token needs an admin caller.
   */
  async createAgentToken(input: CreateAgentTokenInput): Promise<AccessTokenDTO & { token: string }> {
    const me = this.scope.actor;
    if (this.scope.via || me.kind !== "human") {
      throw new ScaffoldError(
        "FORBIDDEN",
        `Only a human can create an agent token for themselves; ${this.scope.via ?? me.id} is ${this.scope.via ? `acting as ${me.id}` : `a ${me.kind}`}.`,
        "Create it signed in with your own (human) token, or ask an admin: `scaffold token create <agent> --issue --agent --for <you>`.",
      );
    }
    if (input.role === "admin") requireAdmin(this.scope, "Issuing an admin access token", "scaffold token create <id> --issue --role admin");
    return this.issue({ actor: input.agent, kind: "agent", display_name: input.display_name, label: input.label, role: input.role, owner: me.id }, true);
  }

  /**
   * Issue a human token for the calling person themselves, e.g. for `scaffold login` (PLAT-26). The
   * token and user routes refuse agent tokens (decisions.md D50), so the CLI needs one of these. Its
   * role is the caller's own or lower: a member can't get an admin token this way.
   */
  async createCliToken(input: CreateCliTokenInput): Promise<AccessTokenDTO & { token: string }> {
    const me = this.scope.actor;
    if (this.scope.via || me.kind !== "human") {
      throw new ScaffoldError(
        "FORBIDDEN",
        `Only a person can create a CLI token for themselves; ${this.scope.via ?? me.id} is ${this.scope.via ? `acting as ${me.id}` : `a ${me.kind}`}.`,
        "Create it signed in to the web app as yourself (Access tokens), or ask an admin: `scaffold token create <you> --issue`.",
      );
    }
    if (input.role === "admin") requireAdmin(this.scope, "Creating an admin CLI token", "scaffold token create <you> --issue --role admin");
    return this.issue({ actor: me.id, kind: "human", label: input.label, role: input.role }, false);
  }

  /** Create the token (and its actor if missing); `ownAgentOnly` accepts an existing actor only if it is already the owner's agent. */
  private async issue(input: CreateTokenInput, ownAgentOnly: boolean): Promise<AccessTokenDTO & { token: string }> {
    const actorId = normalizeActorId(input.actor);
    const kind = input.kind ?? "human";
    const role = input.role ?? "member";
    if (!ROLES.includes(role)) throw invalid(`Unknown role "${role}".`, `Valid roles: ${ROLES.join(", ")}.`);
    const forHuman = input.owner === undefined ? undefined : normalizeActorId(input.owner);
    if (forHuman !== undefined && kind !== "agent") {
      throw invalid(`Only an agent token can work for a human; "${actorId}" would be a ${kind}.`, "Issue it as an agent's token (--agent, kind \"agent\"), or leave out the human (--for).");
    }
    if (forHuman === actorId) throw invalid(`"${actorId}" can't work for itself.`, "Pass the human's id (--for) and a different id for the agent, e.g. bob and bob-claude.");
    const secret = `scf_${randomBytes(32).toString("base64url")}`;
    const id = this.ids.newId("tok");
    const ts = this.clock.now();
    const owner = await this.db.transaction().execute(async (trx) => {
      const existing = await trx.selectFrom("actors").selectAll().where("id", "=", actorId).executeTakeFirst();
      const shared = this.actors.isShared(actorId);
      if (forHuman !== undefined && shared) {
        throw new ScaffoldError(
          ownAgentOnly ? "FORBIDDEN" : "CONFLICT",
          `"${actorId}" is a shared persona; nobody can own it, so no agent token can work for a human as it.`,
          `Choose another id for the agent, e.g. ${forHuman}-claude${ownAgentOnly ? ", or ask an admin" : ""}.`,
        );
      }
      // The agent's current owner, as the persona checks see it (decisions.md D48 (5)).
      const current = existing?.kind === "agent" && !shared ? existing.owner_id : null;
      const currentHuman = current ? await this.actors.principalOf(trx, current) : null;
      if (ownAgentOnly && existing && !(existing.kind === "agent" && currentHuman === forHuman)) {
        throw new ScaffoldError("FORBIDDEN", `"${actorId}" already exists and isn't one of your agents.`, `Choose another id for your agent, e.g. ${forHuman}-claude, or ask an admin.`);
      }
      if (existing && existing.kind !== kind && (await trx.selectFrom("user_credentials").select("actor_id").where("actor_id", "=", actorId).executeTakeFirst())) {
        throw new ScaffoldError("CONFLICT", `"${actorId}" is a user who signs in with a password, so it stays a ${existing.kind}.`, `Pass kind "${existing.kind}" to issue a token for them, or choose another id for the agent.`);
      }
      if (existing && existing.kind !== kind && existing.last_seen_at !== null) {
        throw new ScaffoldError(
          "CONFLICT",
          `"${actorId}" already exists as a ${existing.kind}.`,
          `Pass kind "${existing.kind}" to issue a token for it, or choose another id.`,
        );
      }
      if (forHuman !== undefined) await this.checkOwner(trx, actorId, forHuman, currentHuman);
      // An agent works for a human only when that was confirmed with --for (or createAgentToken). An
      // agent that already holds a token keeps the human it was linked to; a persona someone
      // registered but that holds no token yet needs --for, so its registrant can't claim the token.
      if (forHuman === undefined && current && kind === "agent" && !(await this.actors.holdsToken(trx, actorId))) {
        const hint = currentHuman && (await this.isHuman(trx, currentHuman)) ? `Pass --for ${currentHuman} to confirm that the agent works for them, or choose another id.` : "Choose another id for the agent.";
        throw new ScaffoldError("CONFLICT", `Agent persona "${actorId}" belongs to ${current}; a token for it would work for ${currentHuman ?? current}.`, hint);
      }
      const owner = kind === "agent" ? (forHuman ?? current) : null;
      const previous = existing?.owner_id ?? null;
      if (existing) {
        await trx
          .updateTable("actors")
          .set({ kind, display_name: input.display_name ?? existing.display_name, owner_id: owner })
          .where("id", "=", actorId)
          .execute();
      } else {
        await trx
          .insertInto("actors")
          .values({ id: actorId, kind, display_name: input.display_name ?? null, description: null, created_at: ts, last_seen_at: null, owner_id: owner })
          .execute();
      }
      await trx
        .insertInto("api_tokens")
        .values({ id, actor_id: actorId, label: input.label ?? null, token_hash: hashToken(secret), created_at: ts, last_used_at: null, revoked_at: null, role })
        .execute();
      await this.activity.log(trx, {
        action: "token_created",
        summary: `${this.scope.who} issued ${role === "admin" ? "an admin" : "a member"} access token for ${input.display_name || actorId}${input.label ? ` (${input.label})` : ""}${owner ? `, an agent working for ${owner}` : ""}`,
        ...(owner !== previous ? { changes: { owner: [previous, owner] } } : {}),
      });
      return owner;
    });
    return { id, actor: actorId, actor_kind: kind, role, owner, label: input.label ?? null, created_at: ts, last_used_at: null, revoked_at: null, token: secret };
  }

  /**
   * The human an agent token works for must be a known human, and an agent that already works for
   * someone (`current`: its owner's principal) keeps them.
   */
  private async checkOwner(trx: Db, agent: string, human: string, current: string | null) {
    const row = await trx.selectFrom("actors").select("kind").where("id", "=", human).executeTakeFirst();
    if (!row) throw notFound(`Human "${human}"`, "Issue them a token first (scaffold token create <id> --issue), or check the id with scaffold user list.");
    if (row.kind !== "human") throw invalid(`"${human}" is a ${row.kind}; an agent token can only work for a human.`, "Pass a human's id (--for); scaffold user list lists the people.");
    if (current && current !== human) {
      throw new ScaffoldError("CONFLICT", `Agent "${agent}" already works for ${current}.`, `Choose another id for ${human}'s agent (e.g. ${human}-claude), or leave out the human (--for) to issue another token for ${current}'s agent.`);
    }
  }

  private async isHuman(trx: Db, id: string): Promise<boolean> {
    return (await trx.selectFrom("actors").select("kind").where("id", "=", id).executeTakeFirst())?.kind === "human";
  }

  async listTokens(opts: { includeRevoked?: boolean } = {}): Promise<AccessTokenDTO[]> {
    requireAdmin(this.scope, "Listing access tokens", "scaffold token list --all");
    return this.tokenRows.list(this.db, opts);
  }

  /** Revoke one token by id, or every token of an actor. Returns how many were revoked. */
  async revokeTokens(target: { id?: string; actor?: string }): Promise<number> {
    requireAdmin(this.scope, "Revoking access tokens", "scaffold token revoke <tok_id>");
    if (!target.id && !target.actor) throw invalid("Nothing to revoke.", "Pass a token id (tok_...) or an actor id.");
    let q = this.db.updateTable("api_tokens").set({ revoked_at: this.clock.now() }).where("revoked_at", "is", null);
    if (target.id) q = q.where("id", "=", target.id);
    if (target.actor) q = q.where("actor_id", "=", normalizeActorId(target.actor));
    const res = await q.executeTakeFirst();
    const n = Number(res.numUpdatedRows);
    if (n === 0) throw notFound(`Active token matching ${target.id ?? target.actor}`, "List tokens to see valid ids.");
    await this.activity.log(this.db, { action: "token_revoked", summary: `${this.scope.who} revoked ${n} access token${n === 1 ? "" : "s"} (${target.id ?? target.actor})` });
    return n;
  }

  /** The actor a bearer token authenticates as and its role, or null if it is unknown or revoked. */
  async authenticate(secret: string): Promise<TokenIdentity | null> {
    if (!secret.startsWith("scf_")) return null;
    const row = await this.db
      .selectFrom("api_tokens as t")
      .innerJoin("actors as a", "a.id", "t.actor_id")
      .select(["t.id", "t.role", "t.last_used_at", "a.id as actor_id", "a.kind", "a.display_name", "a.last_seen_at"])
      .where("t.token_hash", "=", hashToken(secret))
      .where("t.revoked_at", "is", null)
      .executeTakeFirst();
    if (!row) return null;
    // Record usage at most once a minute so polling clients don't write on every request.
    const ts = this.clock.now();
    const stale = (v: string | null) => !v || Date.parse(ts) - Date.parse(v) > 60_000;
    if (stale(row.last_used_at)) await this.db.updateTable("api_tokens").set({ last_used_at: ts }).where("id", "=", row.id).execute();
    if (stale(row.last_seen_at)) await this.db.updateTable("actors").set({ last_seen_at: ts }).where("id", "=", row.actor_id).execute();
    return { actor: { id: row.actor_id, kind: row.kind as ActorKind, display_name: row.display_name }, role: toRole(row.role) };
  }

  async countTokens(): Promise<number> {
    const r = await this.db.selectFrom("api_tokens").select((eb) => eb.fn.countAll().as("n")).where("revoked_at", "is", null).executeTakeFirstOrThrow();
    return Number(r.n);
  }
}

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
import { ROLES, toRole, type Role } from "../actor/role.js";
import { requireAdmin } from "../../shared/permissions.js";
import { hashToken } from "./token-hash.js";
import type { AccessTokenDTO } from "./token.dto.js";
import type { CreateTokenInput } from "./token.input.js";

/** An authenticated bearer token: who it acts as and what it may do. */
export interface TokenIdentity {
  actor: Actor;
  role: Role;
}

/**
 * Access tokens (network deployments). Creating, listing and revoking them is admin-only
 * (decisions.md D48); today only the admin CLI calls them, and they are not exposed over HTTP or MCP.
 */
export class TokenService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Issue a bearer token that authenticates as `actor`. The secret is returned once; only its hash is stored. */
  async createToken(input: CreateTokenInput): Promise<AccessTokenDTO & { token: string }> {
    requireAdmin(this.scope, "Issuing an access token", "scaffold-admin token create");
    const actorId = normalizeActorId(input.actor);
    const kind = input.kind ?? "human";
    const role = input.role ?? "member";
    if (!ROLES.includes(role)) throw invalid(`Unknown role "${role}".`, `Valid roles: ${ROLES.join(", ")}.`);
    const secret = `scf_${randomBytes(32).toString("base64url")}`;
    const id = this.ids.newId("tok");
    const ts = this.clock.now();
    await this.db.transaction().execute(async (trx) => {
      const existing = await trx.selectFrom("actors").selectAll().where("id", "=", actorId).executeTakeFirst();
      if (existing && existing.kind !== kind && existing.last_seen_at !== null) {
        throw new ScaffoldError(
          "CONFLICT",
          `"${actorId}" already exists as a ${existing.kind}.`,
          `Pass kind "${existing.kind}" to issue a token for it, or choose another id.`,
        );
      }
      if (existing) {
        await trx
          .updateTable("actors")
          .set({ kind, display_name: input.display_name ?? existing.display_name })
          .where("id", "=", actorId)
          .execute();
      } else {
        await trx
          .insertInto("actors")
          .values({ id: actorId, kind, display_name: input.display_name ?? null, description: null, created_at: ts, last_seen_at: null })
          .execute();
      }
      await trx
        .insertInto("api_tokens")
        .values({ id, actor_id: actorId, label: input.label ?? null, token_hash: hashToken(secret), created_at: ts, last_used_at: null, revoked_at: null, role })
        .execute();
      await this.activity.log(trx, { action: "token_created", summary: `${this.scope.who} issued ${role === "admin" ? "an admin" : "a member"} access token for ${input.display_name || actorId}${input.label ? ` (${input.label})` : ""}` });
    });
    return { id, actor: actorId, actor_kind: kind, role, label: input.label ?? null, created_at: ts, last_used_at: null, revoked_at: null, token: secret };
  }

  async listTokens(opts: { includeRevoked?: boolean } = {}): Promise<AccessTokenDTO[]> {
    requireAdmin(this.scope, "Listing access tokens", "scaffold-admin token list");
    let q = this.db
      .selectFrom("api_tokens as t")
      .innerJoin("actors as a", "a.id", "t.actor_id")
      .select(["t.id", "t.actor_id", "a.kind", "t.role", "t.label", "t.created_at", "t.last_used_at", "t.revoked_at"])
      .orderBy("t.created_at");
    if (!opts.includeRevoked) q = q.where("t.revoked_at", "is", null);
    const rows = await q.execute();
    return rows.map((r) => ({ id: r.id, actor: r.actor_id, actor_kind: r.kind as ActorKind, role: toRole(r.role), label: r.label, created_at: r.created_at, last_used_at: r.last_used_at, revoked_at: r.revoked_at }));
  }

  /** Revoke one token by id, or every token of an actor. Returns how many were revoked. */
  async revokeTokens(target: { id?: string; actor?: string }): Promise<number> {
    requireAdmin(this.scope, "Revoking access tokens", "scaffold-admin token revoke");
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

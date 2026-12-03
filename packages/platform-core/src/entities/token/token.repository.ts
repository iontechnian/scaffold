import type { Db } from "../../shared/db.js";
import type { ActorKind } from "../actor/actor-kind.js";
import { toRole } from "../actor/role.js";
import type { AccessTokenDTO } from "./token.dto.js";

/** Token lookups the token services share, as DTOs (never the hash). Stateless; every method takes the executor. */
export class TokenRepository {
  private query(db: Db) {
    return db
      .selectFrom("api_tokens as t")
      .innerJoin("actors as a", "a.id", "t.actor_id")
      .select(["t.id", "t.actor_id", "a.kind", "a.owner_id", "t.role", "t.label", "t.created_at", "t.last_used_at", "t.revoked_at"]);
  }

  /** Every token (only those of `actors`, when given), oldest first; revoked ones only with `includeRevoked`. */
  async list(db: Db, opts: { includeRevoked?: boolean; actors?: string[] } = {}): Promise<AccessTokenDTO[]> {
    if (opts.actors?.length === 0) return [];
    let q = this.query(db).orderBy("t.created_at").orderBy("t.id");
    if (!opts.includeRevoked) q = q.where("t.revoked_at", "is", null);
    if (opts.actors) q = q.where("t.actor_id", "in", opts.actors);
    return (await q.execute()).map(toDto);
  }

  async get(db: Db, id: string): Promise<AccessTokenDTO | null> {
    const row = await this.query(db).where("t.id", "=", id).executeTakeFirst();
    return row ? toDto(row) : null;
  }
}

interface TokenRow {
  id: string;
  actor_id: string;
  kind: string;
  owner_id: string | null;
  role: string | null;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

const toDto = (r: TokenRow): AccessTokenDTO => ({
  id: r.id,
  actor: r.actor_id,
  actor_kind: r.kind as ActorKind,
  role: toRole(r.role),
  owner: r.kind === "agent" ? r.owner_id : null,
  label: r.label,
  created_at: r.created_at,
  last_used_at: r.last_used_at,
  revoked_at: r.revoked_at,
});

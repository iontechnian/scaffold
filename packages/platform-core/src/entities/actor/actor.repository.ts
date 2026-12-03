import type { Clock } from "../../shared/clock.js";
import type { PlatformDB } from "../../db/schema.js";
import { asPlatformDb, type Db } from "../../shared/db.js";
import type { ActorKind } from "./actor-kind.js";
import type { Actor, ActorDTO } from "./actor.dto.js";
import { principal } from "./actor-principal.js";

export class ActorRepository {
  constructor(private readonly clock: Clock) {}

  /**
   * Make sure an actor row exists (unknown ids become humans that have never been seen). Takes any
   * module's handle or transaction, like `ActivityLogger.log`, since modules call it inside theirs.
   */
  async ensure<D extends PlatformDB>(moduleDb: Db<D>, id: string) {
    const db = asPlatformDb(moduleDb);
    const exists = await db.selectFrom("actors").select("id").where("id", "=", id).executeTakeFirst();
    if (!exists) {
      await db.insertInto("actors").values({ id, kind: "human", display_name: null, description: null, created_at: this.clock.now(), last_seen_at: null }).execute();
    }
  }

  /** Record that `actor` is active: create it, or refresh its kind, name and last_seen_at. */
  async touch(db: Db, actor: Actor) {
    const existing = await db.selectFrom("actors").selectAll().where("id", "=", actor.id).executeTakeFirst();
    if (!existing) {
      await db
        .insertInto("actors")
        .values({
          id: actor.id,
          kind: actor.kind,
          display_name: actor.display_name ?? null,
          description: null,
          created_at: this.clock.now(),
          last_seen_at: this.clock.now(),
        })
        .execute();
    } else {
      await db
        .updateTable("actors")
        .set({
          kind: actor.kind,
          display_name: actor.display_name ?? existing.display_name,
          last_seen_at: this.clock.now(),
        })
        .where("id", "=", actor.id)
        .execute();
    }
  }

  /** The human an actor works for: its row's `principal` (decisions.md D48 (5)). */
  async principalOf(db: Db, id: string): Promise<string> {
    const row = await db.selectFrom("actors").select(["kind", "owner_id"]).where("id", "=", id).executeTakeFirst();
    return principal(id, row);
  }

  async list(db: Db): Promise<ActorDTO[]> {
    const rows = await db.selectFrom("actors").select(["id", "kind", "display_name", "description", "last_seen_at", "owner_id"]).orderBy("id").execute();
    return rows.map(({ owner_id, ...r }) => ({ ...r, kind: r.kind as ActorKind, owner: owner_id }));
  }
}

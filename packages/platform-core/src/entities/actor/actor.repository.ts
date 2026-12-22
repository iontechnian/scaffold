import type { Clock } from "../../shared/clock.js";
import type { PlatformDB } from "../../db/schema.js";
import { asPlatformDb, type Db } from "../../shared/db.js";
import type { ActorKind } from "./actor-kind.js";
import type { Actor, ActorDTO } from "./actor.dto.js";
import { MAX_OWNER_DEPTH, principal } from "./actor-principal.js";

export class ActorRepository {
  /** `sharedPersonas`: every module's shared personas, which never have an owner (decisions.md D48). */
  constructor(
    private readonly clock: Clock,
    private readonly sharedPersonas: ReadonlySet<string> = new Set(),
  ) {}

  /** A module's shared persona: nobody owns it, whatever an older row recorded. */
  isShared(id: string): boolean {
    return this.sharedPersonas.has(id);
  }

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

  /**
   * The human an actor works for: its owners followed to the end (`principal`, decisions.md D48 (5)),
   * shared personas counting as unowned.
   */
  principalOf(db: Db, id: string): Promise<string> {
    return principal(id, (x) => db.selectFrom("actors").select(["kind", "owner_id"]).where("id", "=", x).executeTakeFirst(), this.sharedPersonas);
  }

  /**
   * The agents whose owner chains lead to `human` (not `human` itself): a superset of those whose
   * principal is `human`, found in SQL one chain link at a time. Shared personas are never included.
   */
  async agentsWorkingFor(db: Db, human: string): Promise<string[]> {
    const found = new Set([human]);
    let frontier = [human];
    for (let depth = 0; depth < MAX_OWNER_DEPTH && frontier.length > 0; depth++) {
      const rows = await db.selectFrom("actors").select("id").where("kind", "=", "agent").where("owner_id", "in", frontier).execute();
      frontier = rows.map((r) => r.id).filter((x) => !found.has(x) && !this.isShared(x));
      for (const x of frontier) found.add(x);
    }
    found.delete(human);
    return [...found];
  }

  /** The human `id` works for when that is someone else and really a human, else null (`works_for`). */
  async worksFor(db: Db, id: string): Promise<string | null> {
    const human = await this.principalOf(db, id);
    if (human === id) return null;
    const row = await db.selectFrom("actors").select("kind").where("id", "=", human).executeTakeFirst();
    return row?.kind === "human" ? human : null;
  }

  /** Whether an access token (revoked or not) was ever issued for `id`. */
  async holdsToken(db: Db, id: string): Promise<boolean> {
    return (await db.selectFrom("api_tokens").select("id").where("actor_id", "=", id).executeTakeFirst()) !== undefined;
  }

  /**
   * Who an agent persona belongs to for the persona checks (decisions.md D48): nobody for a shared
   * persona; its owner when it has one; itself when it holds an access token and has no owner (e.g.
   * `ci-bot`), so only that agent and admins may act as or re-register it; nobody otherwise.
   */
  async ownerOf(db: Db, row: { id: string; owner_id: string | null }): Promise<string | null> {
    if (this.isShared(row.id)) return null;
    if (row.owner_id) return row.owner_id;
    return (await this.holdsToken(db, row.id)) ? row.id : null;
  }

  async list(db: Db): Promise<ActorDTO[]> {
    const rows = await db.selectFrom("actors").select(["id", "kind", "display_name", "description", "last_seen_at", "owner_id"]).orderBy("id").execute();
    return rows.map(({ owner_id, ...r }) => ({ ...r, kind: r.kind as ActorKind, owner: owner_id }));
  }
}

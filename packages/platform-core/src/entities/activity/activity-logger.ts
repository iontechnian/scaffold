import type { PlatformDB } from "../../db/schema.js";
import type { Clock } from "../../shared/clock.js";
import { asPlatformDb, type Db } from "../../shared/db.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { ActorScope } from "../actor/actor-scope.js";

export interface ActivityEntry {
  task_id?: string;
  space_id?: string;
  action: string;
  summary: string;
  changes?: Record<string, [unknown, unknown]>;
}

/** Writes the activity log. Every mutation goes through this, attributed to the scope's actor. */
export class ActivityLogger {
  constructor(
    private readonly scope: ActorScope,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /**
   * Takes any module's handle or transaction (`Db<D>` for a `D` that includes the platform tables)
   * and narrows it with `asPlatformDb` here, so the many module call sites can pass their `trx`
   * as they are (docs/suite/platform.md §2).
   */
  async log<D extends PlatformDB>(db: Db<D>, entry: ActivityEntry) {
    await asPlatformDb(db)
      .insertInto("activity")
      .values({
        id: this.ids.newId("act"),
        task_id: entry.task_id ?? null,
        space_id: entry.space_id ?? null,
        actor_id: this.scope.actor.id,
        via: this.scope.via,
        action: entry.action,
        summary: entry.summary,
        changes: entry.changes ? JSON.stringify(entry.changes) : null,
        created_at: this.clock.now(),
      })
      .execute();
  }
}

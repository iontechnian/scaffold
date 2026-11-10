import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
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

  async log(db: Db, entry: ActivityEntry) {
    await db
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

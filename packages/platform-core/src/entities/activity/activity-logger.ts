import type { PlatformDB } from "../../db/schema.js";
import type { Clock } from "../../shared/clock.js";
import { asPlatformDb, type Db } from "../../shared/db.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { ActorScope } from "../actor/actor-scope.js";

export interface ActivityEntry {
  task_id?: string;
  space_id?: string;
  /** The URI of what the entry is about (docs/suite/platform.md §5), e.g. `doc://arch/overview`. */
  subject?: string;
  action: string;
  summary: string;
  changes?: Record<string, [unknown, unknown]>;
}

/**
 * Gives an entry logged without `subject` its default one. A module that labels its entries in
 * another way (Tasker: by `task_id` and `space_id`) passes one to its `ActivityLogger`, so its many
 * call sites don't each build the URI.
 */
export type ActivityDefaultSubject = (entry: ActivityEntry) => string | null;

/** Writes the activity log. Every mutation goes through this, attributed to the scope's actor. */
export class ActivityLogger {
  constructor(
    private readonly scope: ActorScope,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly defaultSubject: ActivityDefaultSubject = () => null,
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
        subject: entry.subject ?? this.defaultSubject(entry),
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

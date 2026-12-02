import type { PlatformDB } from "../../db/schema.js";
import type { Clock } from "../../shared/clock.js";
import { asPlatformDb, type Db } from "../../shared/db.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { LinkRegistry } from "../../links/link-registry.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { splitSubject } from "./activity-subject.js";

export interface ActivityEntry {
  task_id?: string;
  space_id?: string;
  /**
   * The URI of what the entry is about (docs/suite/platform.md §5), e.g. `doc://arch/overview`.
   * Checked and normalized before it is stored, so the `get_activity` subject filter finds it: a
   * fragment or an uppercase scheme is refused, and a link to an existing object of a loaded
   * module's scheme is stored in its stable form (`task://WEB-2` as `task://tsk_...`).
   */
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
    private readonly links: LinkRegistry,
    private readonly defaultSubject: ActivityDefaultSubject = () => null,
  ) {}

  /**
   * Takes any module's handle or transaction (`Db<D>` for a `D` that includes the platform tables)
   * and narrows it with `asPlatformDb` here, so the many module call sites can pass their `trx`
   * as they are (docs/suite/platform.md §2).
   */
  async log<D extends PlatformDB>(db: Db<D>, entry: ActivityEntry) {
    const subject = entry.subject === undefined ? this.defaultSubject(entry) : await this.storedSubject(db, entry.subject);
    await asPlatformDb(db)
      .insertInto("activity")
      .values({
        id: this.ids.newId("act"),
        task_id: entry.task_id ?? null,
        space_id: entry.space_id ?? null,
        subject,
        actor_id: this.scope.actor.id,
        via: this.scope.via,
        action: entry.action,
        summary: entry.summary,
        changes: entry.changes ? JSON.stringify(entry.changes) : null,
        created_at: this.clock.now(),
      })
      .execute();
  }

  /**
   * An explicit subject as it is stored (decisions.md D28). A scheme no loaded module resolves, an
   * unchecked one (`file://`, `https://`) and a link to an object that doesn't exist (an entry about
   * a deletion, logged after it) are stored as given; a malformed link of a module's scheme throws
   * that resolver's VALIDATION error. Default subjects are the module's own stable forms and skip this.
   */
  private async storedSubject<D extends PlatformDB>(db: Db<D>, subject: string): Promise<string> {
    const link = splitSubject(subject, "log")!;
    if (!this.links.schemes().includes(link.scheme)) return subject;
    const described = (await this.links.describe([subject], db)).get(subject);
    return described?.exists ? described.stable! : subject;
  }
}

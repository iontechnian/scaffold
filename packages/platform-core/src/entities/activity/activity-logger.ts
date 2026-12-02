import type { PlatformDB } from "../../db/schema.js";
import type { Clock } from "../../shared/clock.js";
import { asPlatformDb, type Db } from "../../shared/db.js";
import { invalid, ScaffoldError } from "../../shared/errors.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { LinkRegistry } from "../../links/link-registry.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { splitSubject } from "./activity-subject.js";
import { subjectMatches } from "./activity-subject-filter.js";

export interface ActivityEntry {
  task_id?: string;
  space_id?: string;
  /**
   * The URI of what the entry is about (docs/suite/platform.md §5), e.g. `doc://arch/overview`.
   * Checked and normalized before it is stored, so the `get_activity` subject filter finds it and
   * each object's history stays under one URI (decisions.md D32): a fragment or an uppercase scheme
   * is refused, and a link to an existing object of a loaded module's scheme is stored in its stable
   * form (`task://WEB-2` as `task://tsk_...`). A link of such a scheme to an object that no longer
   * exists is accepted only in the form its earlier entries are stored under, so log a deletion
   * under the object's stable URI (or before removing its row). Omitted, `null` or `undefined`, the
   * logger's default subject is used. An explicit subject can be refused, so it must be logged on
   * the mutation's own transaction (`trx`): a refusal then rolls the mutation back.
   */
  subject?: string | null;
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
    const subject = entry.subject == null ? this.defaultSubject(entry) : await this.storedSubject(db, entry.subject);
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
   * An explicit subject as it is stored (decisions.md D28, D32). Refused outside a transaction, so a
   * refusal can't leave a committed mutation without its entry. A scheme no loaded module resolves
   * and an unchecked one (`file://`, `https://`) are stored as given; a malformed link of a module's
   * scheme throws that resolver's VALIDATION error. A link to an existing object is stored stable; a
   * link to a missing one only when entries are already stored under exactly that URI (in practice
   * its stable form: an entry about a deletion), and NOT_FOUND otherwise, so a readable form logged
   * after the deletion can't split the object's history or be inherited by a path reused later.
   * Default subjects are the module's own stable forms and skip all this.
   */
  private async storedSubject<D extends PlatformDB>(db: Db<D>, subject: string): Promise<string> {
    if (!db.isTransaction) {
      throw invalid(
        `The activity subject "${subject}" was logged outside a transaction, so a refused subject would leave the mutation without its entry.`,
        "Log an entry with an explicit subject inside the mutation's transaction: pass its trx to ActivityLogger.log.",
      );
    }
    const link = splitSubject(subject, "log")!;
    if (!this.links.schemes().includes(link.scheme)) return subject;
    const described = (await this.links.describe([subject], db)).get(subject);
    if (described && !described.checked) return subject;
    if (described?.exists) return described.stable!;
    // subjectMatches for the index; the "=" keeps a subject ending in "/" from matching as a prefix.
    const stored = await asPlatformDb(db)
      .selectFrom("activity")
      .select("id")
      .where(subjectMatches("subject", subject))
      .where("subject", "=", subject)
      .limit(1)
      .executeTakeFirst();
    if (stored) return subject;
    throw new ScaffoldError(
      "NOT_FOUND",
      `Cannot log activity under "${subject}": no such object, and no activity is recorded under that URI.`,
      "Log an entry about an object that exists, or about a deleted one under its stable URI (the form its earlier entries are stored under), or log it before removing the object's row.",
    );
  }
}

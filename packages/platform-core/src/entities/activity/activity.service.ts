import type { Db } from "../../shared/db.js";
import { normalizeDate } from "../../shared/dates.js";
import { invalid, ScaffoldError } from "../../shared/errors.js";
import { parseJson } from "../../shared/json.js";
import type { LinkRegistry } from "../../links/link-registry.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { splitSubject } from "./activity-subject.js";
import { subjectMatches } from "./activity-subject-filter.js";
import type { ActivitySubjectResolver } from "./activity-subject-resolver.js";
import type { ActivityDTO } from "./activity.dto.js";
import type { GetActivityInput } from "./activity.shapes.js";

export class ActivityService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly subjects: ActivitySubjectResolver,
    private readonly links: LinkRegistry,
  ) {}

  async getActivity(input: GetActivityInput): Promise<{ entries: ActivityDTO[]; cursor: string | null }> {
    let q = this.db
      .selectFrom("activity as ac")
      .select(["ac.id", "ac.task_id", "ac.space_id", "ac.subject", "ac.actor_id", "ac.via", "ac.action", "ac.summary", "ac.changes", "ac.created_at"]);
    if (input.task) q = q.where("ac.task_id", "=", await this.subjects.taskId(input.task));
    if (input.space) q = q.where("ac.space_id", "=", await this.subjects.spaceId(input.space));
    if (input.subject) q = q.where(subjectMatches("ac.subject", await this.storedSubject(input.subject)));
    if (input.actor) q = q.where("ac.actor_id", "=", this.scope.ref(input.actor));
    const limit = input.limit ?? 50;
    let rows;
    if (input.since) {
      const since = input.since.trim();
      q = since.startsWith("act_") ? q.where("ac.id", ">", since) : q.where("ac.created_at", ">", normalizeDate(since, "since")!);
      rows = await q.orderBy("ac.id").limit(limit).execute();
    } else {
      rows = (await q.orderBy("ac.id", "desc").limit(limit).execute()).reverse();
    }
    const labels = await this.subjects.label(rows);
    const entries = rows.map(
      (r, i): ActivityDTO => ({
        id: r.id,
        task_ref: labels[i]!.task_ref,
        space: labels[i]!.space,
        subject: r.subject,
        actor: r.actor_id,
        via: r.via,
        action: r.action,
        summary: r.summary,
        changes: parseJson(r.changes),
        created_at: r.created_at,
      }),
    );
    return { entries, cursor: entries.at(-1)?.id ?? input.since ?? null };
  }

  /**
   * The URI a subject filter is matched against (decisions.md D28). Entries are logged with each
   * object's stable form, so the link registry normalizes an exact subject to it (`task://WEB-2`
   * becomes `task://tsk_...`, `space://WEB` becomes `space://spc_...`). As given: schemes no loaded
   * module resolves (`doc://` without Docs, `task://` without Tasker) and unchecked ones, a bare
   * scheme prefix (`task://`), and a stable form that entries are stored under although its object
   * no longer exists. An object that is missing and has no entries is NOT_FOUND. Every subject, a
   * prefix included, is checked first: a fragment or an uppercase scheme is refused (VALIDATION).
   */
  private async storedSubject(subject: string): Promise<string> {
    const link = splitSubject(subject, "filter");
    if (!link || !this.links.schemes().includes(link.scheme)) return subject;
    if (subject.endsWith("/")) return this.storedPrefix(subject);
    try {
      return (await this.links.normalize([subject], "stable")).get(subject) ?? subject;
    } catch (e) {
      if (!(e instanceof ScaffoldError) || e.code !== "NOT_FOUND") throw e;
      const stored = await this.db.selectFrom("activity").select("id").where(subjectMatches("subject", subject)).limit(1).executeTakeFirst();
      if (stored) return subject;
      throw new ScaffoldError(
        "NOT_FOUND",
        `"${subject}" not found: no such object, and no activity is recorded under that URI.`,
        'Check the reference (e.g. with query_tasks or get_overview), or pass a prefix ending in "/" such as "task://" to list every entry of that kind.',
      );
    }
  }

  /**
   * A prefix is matched as written, but entries are stored under stable forms, so a prefix built
   * from an object's readable form (`task://WEB-2/`, a collection by its name) would silently match
   * nothing: refused, with the filters that do match (the exact URI, which is normalized, or the bare
   * scheme; nothing is stored below an object's stable URI unless its module logs paths there). A prefix that isn't one object's URI plus "/"
   * (the resolver rejects it, or nothing is there) is left as given.
   */
  private async storedPrefix(prefix: string): Promise<string> {
    const object = prefix.replace(/\/+$/, "");
    let stable: string | null;
    try {
      stable = (await this.links.describe([object])).get(object)?.stable ?? null;
    } catch (e) {
      if (e instanceof ScaffoldError) return prefix;
      throw e;
    }
    if (stable === null || stable === object) return prefix;
    throw invalid(
      `Entries are stored under each object's stable URI, and a prefix matches as written, so "${prefix}" can never match.`,
      `Filter by "${object}" for that object's own entries (refs are resolved there), or by "${prefix.slice(0, prefix.indexOf("://") + 3)}" (with another filter, such as space, to narrow it) for every entry of that kind.`,
    );
  }
}

import type { Db } from "../../shared/db.js";
import { normalizeDate } from "../../shared/dates.js";
import { parseJson } from "../../shared/json.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { subjectMatches } from "./activity-subject-filter.js";
import type { ActivitySubjectResolver } from "./activity-subject-resolver.js";
import type { ActivityDTO } from "./activity.dto.js";
import type { GetActivityInput } from "./activity.shapes.js";

export class ActivityService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly subjects: ActivitySubjectResolver,
  ) {}

  async getActivity(input: GetActivityInput): Promise<{ entries: ActivityDTO[]; cursor: string | null }> {
    let q = this.db
      .selectFrom("activity as ac")
      .select(["ac.id", "ac.task_id", "ac.space_id", "ac.subject", "ac.actor_id", "ac.via", "ac.action", "ac.summary", "ac.changes", "ac.created_at"]);
    if (input.task) q = q.where("ac.task_id", "=", await this.subjects.taskId(input.task));
    if (input.space) q = q.where("ac.space_id", "=", await this.subjects.spaceId(input.space));
    if (input.subject) q = q.where(subjectMatches("ac.subject", input.subject));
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
}

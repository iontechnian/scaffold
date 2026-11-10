import type { Db } from "../../shared/db.js";
import { normalizeDate } from "../../shared/dates.js";
import { parseJson } from "../../shared/json.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { TaskRepository } from "../task/task.repository.js";
import type { ActivityDTO } from "./activity.dto.js";
import type { GetActivityInput } from "./activity.shapes.js";

export class ActivityService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly spaces: SpaceRepository,
  ) {}

  async getActivity(input: GetActivityInput): Promise<{ entries: ActivityDTO[]; cursor: string | null }> {
    const db = this.db;
    let q = db
      .selectFrom("activity as ac")
      .leftJoin("tasks as t", "t.id", "ac.task_id")
      .leftJoin("spaces as s", "s.id", "ac.space_id")
      .select(["ac.id", "ac.actor_id", "ac.via", "ac.action", "ac.summary", "ac.changes", "ac.created_at", "s.key as space_key", "t.number as task_number"]);
    if (input.task) q = q.where("ac.task_id", "=", (await this.tasks.resolveRow(db, input.task)).id);
    if (input.space) q = q.where("ac.space_id", "=", (await this.spaces.resolve(db, input.space)).id);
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
    const entries = rows.map(
      (r): ActivityDTO => ({
        id: r.id,
        task_ref: r.task_number != null && r.space_key ? `${r.space_key}-${r.task_number}` : null,
        space: r.space_key ?? null,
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

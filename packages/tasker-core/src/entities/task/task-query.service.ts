import { sql } from "kysely";
import { type Clock, normalizeDate, parseJson, type ActivityService, type ActorScope } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { CommentRepository } from "../comment/comment.repository.js";
import type { ListRepository } from "../list/list.repository.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import { isClosed } from "../status/is-closed.js";
import { CLOSED_CATEGORIES, STATUS_CATEGORIES, type StatusCategory } from "../status/status-category.js";
import { activeLease } from "./lease.js";
import { priorityToInt } from "./priority.js";
import { normalizeTag } from "./tag.js";
import type { TaskDetailEnricher, TaskQueryExtension } from "./task-extensions.js";
import type { TaskHydrator } from "./task-hydrator.js";
import { refOf, type TaskRow } from "./task-row.js";
import { toTaskCompact } from "./task-compact.js";
import type { TaskCompact, TaskDetail, TaskLink, TaskSummary } from "./task.dto.js";
import type { TaskRepository } from "./task.repository.js";
import type { GetTaskInput, QueryTasksInput } from "./task.shapes.js";

export class TaskQueryService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly spaces: SpaceRepository,
    private readonly lists: ListRepository,
    private readonly hydrator: TaskHydrator,
    private readonly comments: CommentRepository,
    private readonly activityService: ActivityService,
    private readonly queryExtensions: TaskQueryExtension[],
    private readonly detailEnrichers: TaskDetailEnricher[],
    private readonly clock: Clock,
  ) {}

  /** The compact form of one task (what the MCP write tools return by default). */
  async getCompact(id: string): Promise<TaskCompact> {
    const row = await this.tasks.resolveRow(this.db, id);
    const [summary] = await this.hydrator.hydrate(this.db, [row]);
    return toTaskCompact(summary!, row.version, activeLease(row, this.clock.now()));
  }

  async queryTasks(input: QueryTasksInput): Promise<{ tasks: TaskSummary[]; total: number; has_more: boolean }> {
    for (const ext of this.queryExtensions) if (ext.prepare) input = await ext.prepare(input);
    const db = this.db;
    let q = this.tasks.query(db);
    let space: SpacesTable | null = null;
    if (input.space) {
      space = await this.spaces.resolve(db, input.space);
      q = q.where("t.space_id", "=", space.id);
    }
    if (input.list) {
      const list = await this.lists.resolve(db, space, input.list);
      q = q.where("t.list_id", "=", list.id);
    }
    if (input.status?.length) {
      const cats = input.status.map((s) => s.trim().toLowerCase()).filter((s) => (STATUS_CATEGORIES as readonly string[]).includes(s));
      const names = input.status.map((s) => s.trim().toLowerCase());
      q = q.where((eb) =>
        eb.or([
          ...(cats.length ? [eb("st.category", "in", cats)] : []),
          eb(eb.fn("lower", ["st.name"]), "in", names),
        ]),
      );
    } else if (!input.include_closed) {
      q = q.where("st.category", "not in", [...CLOSED_CATEGORIES]);
    }
    if (!input.include_archived) q = q.where("t.archived_at", "is", null);
    if (input.assignee) {
      if (input.assignee.trim().toLowerCase() === "none") {
        q = q.where((eb) => eb.not(eb.exists(eb.selectFrom("task_assignees as a").select("a.task_id").whereRef("a.task_id", "=", "t.id"))));
      } else {
        const actorId = this.scope.ref(input.assignee);
        q = q.where((eb) =>
          eb.exists(eb.selectFrom("task_assignees as a").select("a.task_id").whereRef("a.task_id", "=", "t.id").where("a.actor_id", "=", actorId)),
        );
      }
    }
    for (const tag of input.tags ?? []) {
      q = q.where((eb) =>
        eb.exists(eb.selectFrom("task_tags as tg").select("tg.task_id").whereRef("tg.task_id", "=", "t.id").where("tg.tag", "=", normalizeTag(tag))),
      );
    }
    if (input.priority?.length) q = q.where("t.priority", "in", input.priority.map(priorityToInt));
    if (input.parent) {
      if (input.parent.trim().toLowerCase() === "none") q = q.where("t.parent_id", "is", null);
      else q = q.where("t.parent_id", "=", (await this.tasks.resolveRow(db, input.parent)).id);
    }
    if (input.text?.trim()) {
      const text = input.text.trim();
      const pattern = `%${text.toLowerCase()}%`;
      // A ref like "TASKER-25" isn't stored in title or description, so also match the task it names.
      const ref = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(text);
      q = q.where((eb) =>
        eb.or([
          eb(eb.fn("lower", ["t.title"]), "like", pattern),
          eb(eb.fn("lower", ["t.description"]), "like", pattern),
          ...(ref ? [eb.and([eb("s.key", "=", ref[1]!.toUpperCase()), eb("t.number", "=", Number(ref[2]))])] : []),
        ]),
      );
    }
    if (input.due_before) q = q.where("t.due_at", "<=", normalizeDate(input.due_before, "due_before")!);
    if (input.updated_since) q = q.where("t.updated_at", ">=", normalizeDate(input.updated_since, "updated_since")!);
    for (const ext of this.queryExtensions) if (ext.filter) q = await ext.filter(db, q, input, space);

    switch (input.sort ?? "priority") {
      case "priority":
        q = q
          .orderBy(sql`case when t.priority is null then 1 else 0 end`)
          .orderBy("t.priority")
          .orderBy(sql`case when t.due_at is null then 1 else 0 end`)
          .orderBy("t.due_at")
          .orderBy("t.number");
        break;
      case "due":
        q = q.orderBy(sql`case when t.due_at is null then 1 else 0 end`).orderBy("t.due_at").orderBy("t.number");
        break;
      case "updated":
        q = q.orderBy("t.updated_at", "desc");
        break;
      case "created":
        q = q.orderBy("t.created_at", "desc");
        break;
      case "position":
        q = q.orderBy("st.position").orderBy("t.position").orderBy("t.number");
        break;
    }

    let rows = (await q.limit(5000).execute()) as TaskRow[];
    let summaries: TaskSummary[] | null = null;
    if (input.ready_only) {
      summaries = await this.hydrator.hydrate(db, rows);
      summaries = summaries.filter((s) => !s.blocked && s.subtasks_open === 0 && !isClosed(s.status_category));
    }
    const limit = input.limit ?? 50;
    const offset = input.offset ?? 0;
    const total = summaries ? summaries.length : rows.length;
    const page = summaries ? summaries.slice(offset, offset + limit) : await this.hydrator.hydrate(db, rows.slice(offset, offset + limit));
    return { tasks: page, total, has_more: offset + page.length < total };
  }

  async getTask(input: GetTaskInput | string): Promise<TaskDetail> {
    const args = typeof input === "string" ? { task: input } : input;
    const db = this.db;
    const base = await this.tasks.resolveRow(db, args.task);
    const row = (await this.tasks.query(db).where("t.id", "=", base.id).executeTakeFirstOrThrow()) as TaskRow;
    const [summary] = await this.hydrator.hydrate(db, [row]);

    const links = async (ids: string[]): Promise<TaskLink[]> => {
      if (!ids.length) return [];
      const rows = (await this.tasks.query(db).where("t.id", "in", ids).orderBy("t.number").execute()) as TaskRow[];
      return rows.map((r) => ({ ref: refOf(r), title: r.title, status: r.status_name, status_category: r.status_category as StatusCategory }));
    };

    const childIds = (
      await db.selectFrom("tasks").select("id").where("parent_id", "=", row.id).where("archived_at", "is", null).execute()
    ).map((r) => r.id);
    const dependsOn = (await db.selectFrom("task_dependencies").select("depends_on_id").where("task_id", "=", row.id).execute()).map((r) => r.depends_on_id);
    const blocking = (await db.selectFrom("task_dependencies").select("task_id").where("depends_on_id", "=", row.id).execute()).map((r) => r.task_id);

    const commentLimit = commentLimitOf(args);
    const comments = commentLimit !== 0 ? await this.comments.listForTask(db, row, commentLimit) : [];
    const activityLimit = args.activity === false ? 0 : (args.activity_limit ?? 20);
    const activity = activityLimit ? (await this.activityService.getActivity({ task: row.id, limit: activityLimit })).entries : [];

    const detail = {
      ...summary!,
      description: row.description,
      start_at: row.start_at,
      estimate_minutes: row.estimate_minutes,
      metadata: parseJson<Record<string, unknown>>(row.metadata),
      created_by: row.created_by,
      created_at: row.created_at,
      completed_at: row.completed_at,
      archived: row.archived_at !== null,
      version: row.version,
      lease: activeLease(row, this.clock.now()),
      parent: row.parent_id ? ((await links([row.parent_id]))[0] ?? null) : null,
      subtasks: await links(childIds),
      depends_on: await links(dependsOn),
      blocking: await links(blocking),
      comments,
      recent_activity: activity,
    };
    // Enrichers may replace summary fields (checklist progress becomes the item list), as before the split.
    for (const e of this.detailEnrichers) Object.assign(detail, await e.detail(db, row));
    return detail as unknown as TaskDetail;
  }
}

/** How many comments get_task includes: a number, or null for all of them. `comments` wins over `comment_limit`. */
function commentLimitOf(args: Pick<GetTaskInput, "comments" | "comment_limit">): number | null {
  if (args.comments === "none") return 0;
  if (args.comments === "all") return null;
  if (args.comments?.startsWith("last:")) return Number(args.comments.slice("last:".length));
  return args.comment_limit ?? 50;
}

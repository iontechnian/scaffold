import { type Clock, normalizeDate, invalid, TaskerError, type IdGenerator, parseJson, sameSet, type ActivityLogger, describeChanges, type ActorScope, type ActorRepository } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { CommentService } from "../comment/comment.service.js";
import type { ListRepository } from "../list/list.repository.js";
import type { ListsTable } from "../list/list.table.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import { isClosed } from "../status/is-closed.js";
import type { StatusRepository } from "../status/status.repository.js";
import type { ProcessSettingRepository } from "../playbook/process-setting.repository.js";
import { intToPriority, priorityToInt } from "./priority.js";
import { normalizeTag } from "./tag.js";
import type { TaskCreateHook, TaskUpdateHook } from "./task-extensions.js";
import type { TaskHydrator } from "./task-hydrator.js";
import type { TaskQueryService } from "./task-query.service.js";
import { refOf, type TaskRow } from "./task-row.js";
import { activeLease } from "./lease.js";
import { toTaskCompact, type Shaped } from "./task-compact.js";
import type { TaskDetail, TaskSummary } from "./task.dto.js";
import type { TaskRepository } from "./task.repository.js";
import type { CreateTasksInput, NewTaskInput, TaskResponseDetail, UpdateTaskInput } from "./task.shapes.js";
import type { TasksTable } from "./task.table.js";

export class TaskWriteService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly spaces: SpaceRepository,
    private readonly lists: ListRepository,
    private readonly statuses: StatusRepository,
    private readonly settings: ProcessSettingRepository,
    private readonly actors: ActorRepository,
    private readonly hydrator: TaskHydrator,
    private readonly query: TaskQueryService,
    private readonly comments: CommentService,
    private readonly createHooks: TaskCreateHook[],
    private readonly updateHooks: TaskUpdateHook[],
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async createTasks<D extends TaskResponseDetail = "full">(
    input: CreateTasksInput & { detail?: D },
  ): Promise<{ created: Shaped<D, TaskSummary>[] }> {
    const ids = await this.db.transaction().execute(async (trx) => {
      const parent = input.parent ? await this.tasks.resolveRow(trx, input.parent) : null;
      let space: SpacesTable;
      let list: ListsTable;
      if (parent) {
        space = await this.spaces.byId(trx, parent.space_id);
        list = input.list ? await this.lists.resolve(trx, space, input.list) : await this.lists.byId(trx, parent.list_id);
      } else if (input.list && !input.space) {
        list = await this.lists.resolve(trx, null, input.list);
        space = await this.spaces.byId(trx, list.space_id);
      } else {
        space = await this.spaces.require(trx, input.space);
        list = input.list ? await this.lists.resolve(trx, space, input.list) : await this.lists.defaultFor(trx, space);
      }
      if (list.space_id !== space.id) throw invalid(`List "${list.name}" is not in space ${space.key}.`);
      const statuses = await this.statuses.forSpace(trx, space.id);
      // Where a task without a status starts: resolved once per call, for subtasks too.
      const preferBacklog = (await this.settings.effective(trx, "new_tasks_start_in_backlog", space.id)).value;
      const initial = this.statuses.default(statuses, { preferBacklog });

      const created: string[] = [];
      const insert = async (node: NewTaskInput, parentId: string | null) => {
        const number = await this.tasks.nextNumber(trx, space.id);
        const status = node.status ? this.statuses.resolve(statuses, node.status, space.key) : initial;
        const ts = this.clock.now();
        const id = this.ids.newId("tsk");
        await trx
          .insertInto("tasks")
          .values({
            id,
            space_id: space.id,
            list_id: list.id,
            parent_id: parentId,
            number,
            title: node.title.trim(),
            description: node.description ?? null,
            status_id: status.id,
            priority: node.priority ? priorityToInt(node.priority) : null,
            due_at: normalizeDate(node.due_at, "due_at") ?? null,
            start_at: normalizeDate(node.start_at, "start_at") ?? null,
            estimate_minutes: node.estimate_minutes ?? null,
            position: number * 1024,
            metadata: node.metadata ? JSON.stringify(node.metadata) : null,
            lease_owner: null,
            lease_expires_at: null,
            created_by: this.scope.actor.id,
            created_at: ts,
            updated_at: ts,
            completed_at: isClosed(status.category) ? ts : null,
            archived_at: null,
            version: 1,
          })
          .execute();
        for (const a of new Set((node.assignees ?? []).map((a) => this.scope.ref(a)))) {
          await this.actors.ensure(trx, a);
          await trx.insertInto("task_assignees").values({ task_id: id, actor_id: a, assigned_at: ts }).execute();
        }
        for (const tag of new Set((node.tags ?? []).map(normalizeTag).filter(Boolean))) {
          await trx.insertInto("task_tags").values({ task_id: id, tag }).execute();
        }
        for (const dep of node.depends_on ?? []) {
          const target = await this.tasks.resolveRow(trx, dep);
          await trx.insertInto("task_dependencies").values({ task_id: id, depends_on_id: target.id, created_at: ts }).execute();
        }
        for (const hook of this.createHooks) await hook.onCreate(trx, { space, taskId: id, node, ts });
        const ref = `${space.key}-${number}`;
        await this.activity.log(trx, { task_id: id, space_id: space.id, action: "created", summary: `${this.scope.who} created ${ref} "${node.title.trim()}"` });
        created.push(id);
        for (const sub of node.subtasks ?? []) await insert(sub, id);
      };
      for (const node of input.tasks) await insert(node, parent?.id ?? null);
      return created;
    });

    const rows = (await this.tasks.query(this.db).where("t.id", "in", ids).orderBy("t.number").execute()) as TaskRow[];
    const created = await this.hydrator.hydrate(this.db, rows);
    if (input.detail === "compact") {
      const byId = new Map(rows.map((r) => [r.id, r]));
      const at = this.clock.now();
      const compact = (s: TaskSummary) => {
        const row = byId.get(s.id)!;
        return toTaskCompact(s, row.version, activeLease(row, at));
      };
      return { created: created.map(compact) as Shaped<D, TaskSummary>[] };
    }
    return { created: created as Shaped<D, TaskSummary>[] };
  }

  async updateTask<D extends TaskResponseDetail = "full">(input: UpdateTaskInput & { detail?: D }): Promise<Shaped<D, TaskDetail>> {
    const id = await this.db.transaction().execute((trx) => this.applyUpdate(trx, input));
    if (input.detail === "compact") return (await this.query.getCompact(id)) as Shaped<D, TaskDetail>;
    return (await this.query.getTask(id)) as Shaped<D, TaskDetail>;
  }

  /**
   * update_task's work inside the caller's transaction (`trx`), so another write can share it
   * (release_task releases the lease and updates in one, so a refused update changes nothing).
   * Returns the task's id.
   */
  async applyUpdate(trx: Db, input: UpdateTaskInput): Promise<string> {
    const row = await this.tasks.resolveRow(trx, input.task);
    const ref = refOf(row);
    if (input.expected_version !== undefined && input.expected_version !== row.version) {
      throw new TaskerError(
        "CONFLICT",
        `${ref} has changed (version ${row.version}, you expected ${input.expected_version}).`,
        "Re-read the task with get_task, then retry your update.",
      );
    }
    const space = await this.spaces.byId(trx, row.space_id);
    const statuses = await this.statuses.forSpace(trx, space.id);
    const patch: Partial<TasksTable> = {};
    const changes: Record<string, [unknown, unknown]> = {};
    const set = <K extends keyof TasksTable>(field: K, value: TasksTable[K], label: string = field, display?: [unknown, unknown]) => {
      if (row[field] === value) return;
      patch[field] = value;
      changes[label] = display ?? [row[field], value];
    };

    if (input.title !== undefined) set("title", input.title.trim());
    if (input.description !== undefined || input.append_description !== undefined) {
      let desc = input.description !== undefined ? input.description : row.description;
      if (input.append_description) desc = desc ? `${desc.trimEnd()}\n\n${input.append_description}` : input.append_description;
      set("description", desc || null, "description", ["(previous)", "(updated)"]);
    }
    if (input.status !== undefined) {
      const next = this.statuses.resolve(statuses, input.status, space.key);
      if (next.id !== row.status_id) {
        set("status_id", next.id, "status", [row.status_name, next.name]);
        const wasClosed = isClosed(row.status_category);
        const nowClosed = isClosed(next.category);
        if (nowClosed && !wasClosed) {
          patch.completed_at = this.clock.now();
          patch.lease_owner = null;
          patch.lease_expires_at = null;
        } else if (!nowClosed && wasClosed) {
          patch.completed_at = null;
        }
      }
    }
    if (input.priority !== undefined) {
      const p = input.priority === "none" ? null : priorityToInt(input.priority);
      set("priority", p, "priority", [intToPriority(row.priority), intToPriority(p)]);
    }
    if (input.due_at !== undefined) set("due_at", normalizeDate(input.due_at, "due_at") ?? null);
    if (input.start_at !== undefined) set("start_at", normalizeDate(input.start_at, "start_at") ?? null);
    if (input.estimate_minutes !== undefined) set("estimate_minutes", input.estimate_minutes);
    if (input.position !== undefined) set("position", input.position);
    if (input.archived !== undefined) {
      const archivedAt = input.archived ? (row.archived_at ?? this.clock.now()) : null;
      set("archived_at", archivedAt, "archived", [row.archived_at !== null, input.archived]);
    }
    if (input.metadata !== undefined) {
      const merged: Record<string, unknown> = { ...(parseJson<Record<string, unknown>>(row.metadata) ?? {}) };
      for (const [k, v] of Object.entries(input.metadata)) {
        if (v === null) delete merged[k];
        else merged[k] = v;
      }
      const json = Object.keys(merged).length ? JSON.stringify(merged) : null;
      set("metadata", json, "metadata", [parseJson(row.metadata), parseJson(json)]);
    }
    let movedList: ListsTable | null = null;
    if (input.list !== undefined) {
      const list = await this.lists.resolve(trx, space, input.list);
      if (list.space_id !== row.space_id) throw invalid("Tasks can only move between lists in the same space.");
      if (list.id !== row.list_id) {
        set("list_id", list.id, "list", [row.list_name, list.name]);
        movedList = list;
      }
    }
    if (input.parent !== undefined) {
      if (input.parent === null) {
        set("parent_id", null, "parent", [row.parent_number ? `${row.space_key}-${row.parent_number}` : null, null]);
      } else {
        const parent = await this.tasks.resolveRow(trx, input.parent);
        if (parent.space_id !== row.space_id) throw invalid("A subtask must be in the same space as its parent.");
        if (parent.id === row.id || (await this.tasks.descendantIds(trx, row.id)).includes(parent.id)) {
          throw invalid(`Making ${refOf(parent)} the parent of ${ref} would create a cycle.`);
        }
        set("parent_id", parent.id, "parent", [row.parent_number ? `${row.space_key}-${row.parent_number}` : null, refOf(parent)]);
      }
    }

    // Assignees
    const currentAssignees = (await trx.selectFrom("task_assignees").select("actor_id").where("task_id", "=", row.id).execute()).map((a) => a.actor_id);
    let nextAssignees = input.assignees ? input.assignees.map((a) => this.scope.ref(a)) : [...currentAssignees];
    for (const a of input.add_assignees ?? []) nextAssignees.push(this.scope.ref(a));
    const removeA = new Set((input.remove_assignees ?? []).map((a) => this.scope.ref(a)));
    nextAssignees = [...new Set(nextAssignees)].filter((a) => !removeA.has(a));
    if (!sameSet(currentAssignees, nextAssignees)) {
      // No "not in" when nobody is left: an empty list isn't valid SQL, and a NUL sentinel is rejected by Postgres.
      await trx.deleteFrom("task_assignees").where("task_id", "=", row.id).$if(nextAssignees.length > 0, (q) => q.where("actor_id", "not in", nextAssignees)).execute();
      for (const a of nextAssignees.filter((a) => !currentAssignees.includes(a))) {
        await this.actors.ensure(trx, a);
        await trx.insertInto("task_assignees").values({ task_id: row.id, actor_id: a, assigned_at: this.clock.now() }).execute();
      }
      changes.assignees = [currentAssignees, nextAssignees];
    }

    // Tags
    const currentTags = (await trx.selectFrom("task_tags").select("tag").where("task_id", "=", row.id).execute()).map((t) => t.tag);
    let nextTags = input.tags ? input.tags.map(normalizeTag) : [...currentTags];
    for (const t of input.add_tags ?? []) nextTags.push(normalizeTag(t));
    const removeT = new Set((input.remove_tags ?? []).map(normalizeTag));
    nextTags = [...new Set(nextTags)].filter((t) => t && !removeT.has(t));
    if (!sameSet(currentTags, nextTags)) {
      await trx.deleteFrom("task_tags").where("task_id", "=", row.id).execute();
      for (const tag of nextTags) await trx.insertInto("task_tags").values({ task_id: row.id, tag }).execute();
      changes.tags = [currentTags, nextTags];
    }

    for (const hook of this.updateHooks) Object.assign(changes, await hook.onUpdate(trx, { space, row, input }));

    const changed = Object.keys(changes).length > 0;
    if (changed) {
      // With expected_version, the version is checked again by the UPDATE itself: on Postgres (READ
      // COMMITTED) a concurrent update of the same version waits for this row lock, then matches no row,
      // instead of overwriting it. The whole transaction (tags, hooks) rolls back with the CONFLICT.
      const updated = await trx
        .updateTable("tasks")
        .set({ ...patch, updated_at: this.clock.now(), version: row.version + 1 })
        .where("id", "=", row.id)
        .$if(input.expected_version !== undefined, (q) => q.where("version", "=", row.version))
        .executeTakeFirst();
      if (input.expected_version !== undefined && Number(updated.numUpdatedRows) === 0) {
        throw new TaskerError("CONFLICT", `${ref} changed while it was being updated (you expected version ${input.expected_version}).`, "Re-read the task with get_task, then retry your update.");
      }
      if (movedList) {
        const desc = await this.tasks.descendantIds(trx, row.id);
        if (desc.length) await trx.updateTable("tasks").set({ list_id: movedList.id, updated_at: this.clock.now() }).where("id", "in", desc).execute();
      }
      await this.activity.log(trx, {
        task_id: row.id,
        space_id: row.space_id,
        action: changes.status ? "status_changed" : "updated",
        summary: `${this.scope.who} updated ${ref}: ${describeChanges(changes)}`,
        changes,
      });
    }
    if (input.comment?.trim()) {
      await this.comments.insert(trx, row, input.comment, input.comment_kind ?? "comment");
    }
    // With no changes and no comment there is nothing to do; the caller still gets the current state.
    return row.id;
  }
}

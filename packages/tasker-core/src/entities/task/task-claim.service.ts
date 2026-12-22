import { type Clock, invalid, TaskerError, type ActivityLogger, type ActorScope, type ActorRepository } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { isClosed } from "../status/is-closed.js";
import type { StatusRepository } from "../status/status.repository.js";
import { activeLease } from "./lease.js";
import type { ClaimTaskInput, ReleaseTaskInput } from "./task-claim.shapes.js";
import { toTaskCompact, type Shaped } from "./task-compact.js";
import type { TaskHydrator } from "./task-hydrator.js";
import type { TaskQueryService } from "./task-query.service.js";
import { refOf } from "./task-row.js";
import type { TaskWriteService } from "./task-write.service.js";
import type { TaskClaimCompact, TaskDetail } from "./task.dto.js";
import type { TaskRepository } from "./task.repository.js";
import type { TaskResponseDetail } from "./task.shapes.js";
import type { TasksTable } from "./task.table.js";

/** Claims (time-limited leases) and releases. */
export class TaskClaimService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly tasks: TaskRepository,
    private readonly statuses: StatusRepository,
    private readonly actors: ActorRepository,
    private readonly hydrator: TaskHydrator,
    private readonly query: TaskQueryService,
    private readonly write: TaskWriteService,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
  ) {}

  /**
   * Claim = "I'm working on this now". Sets a time-limited lease, assigns the caller, and moves a
   * not-yet-started task into the first in_progress status. Without `task`, picks the best ready
   * task (assigned to you first, then unassigned) and claims it atomically, so parallel agents
   * never grab the same work.
   */
  async claimTask<D extends TaskResponseDetail = "full">(
    input: ClaimTaskInput & { detail?: D },
  ): Promise<{ claimed: Shaped<D, TaskDetail, TaskClaimCompact> | null; message: string }> {
    const me = this.scope.actor.id;
    const leaseMinutes = input.lease_minutes ?? 60;
    if (input.task) {
      const row = await this.tasks.resolveRow(this.db, input.task);
      const ref = refOf(row);
      if (isClosed(row.status_category)) throw invalid(`${ref} is already ${row.status_name}.`, "Reopen it with update_task (status) first if more work is needed.");
      if (!input.force) {
        const [summary] = await this.hydrator.hydrate(this.db, [row]);
        if (summary!.blocked) {
          const detail = await this.query.getTask({ task: row.id, comment_limit: 0, activity_limit: 0 });
          const open = detail.depends_on.filter((d) => !isClosed(d.status_category)).map((d) => `${d.ref} (${d.status})`);
          throw new TaskerError("BLOCKED", `${ref} is blocked by ${open.join(", ")}.`, "Finish those first, or pass force: true.");
        }
        const lease = activeLease(row, this.clock.now());
        if (lease && lease.owner !== me) {
          throw new TaskerError("CONFLICT", `${ref} is claimed by ${lease.owner} until ${lease.expires_at}.`, "Pick another task, or pass force: true to take it over.");
        }
      }
      const ok = await this.db.transaction().execute((trx) => this.performClaim(trx, row.id, leaseMinutes, !!input.force, this.clock.now()));
      if (!ok) throw new TaskerError("CONFLICT", `${ref} was just claimed by someone else.`, "Pick another task.");
      return { claimed: await this.claimed(row.id, input.detail), message: `Claimed ${ref} for ${leaseMinutes} minutes.` };
    }

    // Auto-pick: unleased work in backlog/todo/in_progress (an unleased in_progress task is abandoned
    // work worth resuming). Tasks in review wait on a human; tasks you already hold aren't "next".
    const candidates = await this.query.queryTasks({
      space: input.space,
      list: input.list,
      folder: input.folder,
      tags: input.tags,
      status: ["backlog", "todo", "in_progress"],
      ready_only: true,
      limit: 200,
    });
    const at = this.clock.now();
    const eligible = candidates.tasks
      .filter((t) => t.assignees.length === 0 || t.assignees.includes(me))
      .filter((t) => !t.lease_owner)
      .sort((a, b) => Number(b.assignees.includes(me)) - Number(a.assignees.includes(me)));
    for (const c of eligible) {
      const ok = await this.db.transaction().execute((trx) => this.performClaim(trx, c.id, leaseMinutes, false, at));
      if (ok) return { claimed: await this.claimed(c.id, input.detail), message: `Claimed ${c.ref} for ${leaseMinutes} minutes.` };
    }
    const held = (await this.query.queryTasks({ assignee: "me", limit: 200 })).tasks.filter((t) => t.lease_owner === me).map((t) => t.ref);
    return {
      claimed: null,
      message:
        "No ready, unclaimed tasks match." +
        (held.length ? ` You currently hold: ${held.join(", ")} (claim one by ref to renew its lease).` : "") +
        " Use query_tasks to inspect blocked or assigned work, or create_tasks to add more.",
    };
  }

  async releaseTask<D extends TaskResponseDetail = "full">(input: ReleaseTaskInput & { detail?: D }): Promise<Shaped<D, TaskDetail>> {
    const me = this.scope.actor.id;
    const row = await this.tasks.resolveRow(this.db, input.task);
    const lease = activeLease(row, this.clock.now());
    if (lease && lease.owner !== me) {
      throw new TaskerError("CONFLICT", `${refOf(row)} is claimed by ${lease.owner}, not you.`, "Only the lease owner can release it before it expires.");
    }
    // One transaction: if the update is refused (e.g. the review gate), the lease stays as it was.
    await this.db.transaction().execute(async (trx) => {
      await trx.updateTable("tasks").set({ lease_owner: null, lease_expires_at: null, updated_at: this.clock.now() }).where("id", "=", row.id).execute();
      await this.activity.log(trx, { task_id: row.id, space_id: row.space_id, action: "released", summary: `${this.scope.who} released ${refOf(row)}` });
      if (input.status || input.unassign || input.comment) {
        await this.write.applyUpdate(trx, {
          task: row.id,
          status: input.status,
          remove_assignees: input.unassign ? [me] : undefined,
          comment: input.comment,
          comment_kind: "progress",
        });
      }
    });
    if (input.detail === "compact") return (await this.query.getCompact(row.id)) as Shaped<D, TaskDetail>;
    return (await this.query.getTask(row.id)) as Shaped<D, TaskDetail>;
  }

  /** The claimed task as claim_task returns it: compact with its description and open checklist items, or the full task. */
  private async claimed<D extends TaskResponseDetail>(id: string, detail: D | undefined): Promise<Shaped<D, TaskDetail, TaskClaimCompact>> {
    if (detail === "compact") {
      // getTask without comments or activity, for the description and the checklist its enricher adds.
      const task = await this.query.getTask({ task: id, comment_limit: 0, activity_limit: 0 });
      const { description, checklist } = task;
      const compact: TaskClaimCompact = { ...toTaskCompact(task, task.version, task.lease), description };
      if (checklist?.length) {
        const open = checklist.filter((i) => !i.checked).map((i) => ({ index: i.index, text: i.text }));
        compact.checklist = { done: checklist.length - open.length, total: checklist.length, open };
      }
      return compact as Shaped<D, TaskDetail, TaskClaimCompact>;
    }
    return (await this.query.getTask(id)) as Shaped<D, TaskDetail, TaskClaimCompact>;
  }

  private async performClaim(trx: Db, taskId: string, leaseMinutes: number, force: boolean, at: string): Promise<boolean> {
    const me = this.scope.actor.id;
    const expires = new Date(Date.parse(at) + leaseMinutes * 60_000).toISOString();
    let upd = trx.updateTable("tasks").set({ lease_owner: me, lease_expires_at: expires }).where("id", "=", taskId);
    if (!force) {
      upd = upd.where((eb) => eb.or([eb("lease_owner", "is", null), eb("lease_owner", "=", me), eb("lease_expires_at", "<=", at)]));
    }
    const res = await upd.executeTakeFirst();
    if (Number(res.numUpdatedRows) === 0) return false;

    const row = await this.tasks.resolveRow(trx, taskId);
    const changes: Record<string, [unknown, unknown]> = { lease: [null, `${me} until ${expires}`] };
    const patch: Partial<TasksTable> = { updated_at: this.clock.now(), version: row.version + 1 };
    if (row.status_category === "backlog" || row.status_category === "todo") {
      const statuses = await this.statuses.forSpace(trx, row.space_id);
      const inProgress = statuses.find((s) => s.category === "in_progress");
      if (inProgress) {
        patch.status_id = inProgress.id;
        changes.status = [row.status_name, inProgress.name];
      }
    }
    await trx.updateTable("tasks").set(patch).where("id", "=", taskId).execute();
    await this.actors.ensure(trx, me);
    const assigned = await trx.selectFrom("task_assignees").select("actor_id").where("task_id", "=", taskId).where("actor_id", "=", me).executeTakeFirst();
    if (!assigned) {
      await trx.insertInto("task_assignees").values({ task_id: taskId, actor_id: me, assigned_at: this.clock.now() }).execute();
      changes.assignees = ["", `+${me}`];
    }
    await this.activity.log(trx, { task_id: taskId, space_id: row.space_id, action: "claimed", summary: `${this.scope.who} claimed ${refOf(row)}`, changes });
    return true;
  }
}

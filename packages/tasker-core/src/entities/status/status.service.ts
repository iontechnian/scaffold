import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid, TaskerError } from "../../shared/errors.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { describeChanges } from "../activity/describe-changes.js";
import type { ActorScope } from "../actor/actor-scope.js";
import type { SpaceDTO } from "../space/space.dto.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpaceService } from "../space/space.service.js";
import { DEFAULT_STATUSES } from "./default-statuses.js";
import { isClosed } from "./is-closed.js";
import type { StatusCategory } from "./status-category.js";
import type { StatusRepository } from "./status.repository.js";
import type { CreateStatusInput, DeleteStatusInput, ReorderStatusesInput, UpdateStatusInput } from "./status.shapes.js";
import type { StatusesTable } from "./status.table.js";

/** Categories a space must always keep one status in (TASKER-5). */
const REQUIRED_CATEGORIES: readonly StatusCategory[] = ["todo", "in_progress", "done"];

/**
 * Space settings (TASKER-5): edit a space's workflow statuses. Invariants: status names are unique
 * per space (case-insensitive), and a space never loses its last todo, in_progress or done status,
 * so category shortcuts ("done") keep resolving.
 */
export class StatusService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly statuses: StatusRepository,
    private readonly spaceService: SpaceService,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async createStatus(input: CreateStatusInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const statuses = await this.statuses.forSpace(trx, space.id);
      const name = this.checkStatusName(statuses, input.name, space.key);
      const row: StatusesTable = {
        id: this.ids.newId("sts"),
        space_id: space.id,
        name,
        category: input.category,
        color: input.color ?? DEFAULT_STATUSES.find((d) => d.category === input.category)?.color ?? null,
        position: statuses.length,
        description: input.description?.trim() || null,
      };
      await trx.insertInto("statuses").values(row).execute();
      const order = statuses.map((s) => s.id);
      order.splice(Math.min(input.position ?? order.length, order.length), 0, row.id);
      await this.statuses.renumber(trx, order);
      await this.activity.log(trx, {
        space_id: space.id,
        action: "status_created",
        summary: `${this.scope.who} added status "${name}" (${input.category}) to ${space.key}`,
      });
      return space.id;
    });
    return this.spaceService.getSpace(id);
  }

  async updateStatus(input: UpdateStatusInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const statuses = await this.statuses.forSpace(trx, space.id);
      const status = this.statuses.find(statuses, input.status, space.key);
      const patch: Partial<StatusesTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.name !== undefined && input.name.trim() !== status.name) {
        patch.name = this.checkStatusName(statuses, input.name, space.key, status.id);
        changes.name = [status.name, patch.name];
      }
      if (input.color !== undefined && input.color !== status.color) {
        patch.color = input.color;
        changes.color = [status.color, input.color];
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== status.description) {
          patch.description = desc;
          changes.description = [status.description, desc];
        }
      }
      let recategorised = 0;
      if (input.category !== undefined && input.category !== status.category) {
        const next = input.category;
        this.checkRequiredCategories(space.key, statuses, statuses.map((s) => (s.id === status.id ? { category: next } : s)));
        patch.category = next;
        changes.category = [status.category, next];
        recategorised = await this.syncCompletion(trx, status.id, isClosed(status.category), isClosed(next));
      }
      if (Object.keys(patch).length) await trx.updateTable("statuses").set(patch).where("id", "=", status.id).execute();
      const from = statuses.indexOf(status);
      if (input.position !== undefined && input.position !== from) {
        const order = statuses.map((s) => s.id).filter((s) => s !== status.id);
        order.splice(Math.min(input.position, order.length), 0, status.id);
        await this.statuses.renumber(trx, order);
        if (order.indexOf(status.id) !== from) changes.position = [from, order.indexOf(status.id)];
      }
      if (!Object.keys(changes).length) return space.id;
      await this.activity.log(trx, {
        space_id: space.id,
        action: "status_updated",
        summary:
          `${this.scope.who} updated status "${status.name}" in ${space.key}: ${describeChanges(changes)}` +
          (recategorised ? ` (completion date updated on ${recategorised} task${recategorised === 1 ? "" : "s"})` : ""),
        changes,
      });
      return space.id;
    });
    return this.spaceService.getSpace(id);
  }

  async reorderStatuses(input: ReorderStatusesInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const statuses = await this.statuses.forSpace(trx, space.id);
      const order = input.order.map((ref) => this.statuses.find(statuses, ref, space.key));
      const ids = new Set(order.map((s) => s.id));
      if (ids.size !== order.length || ids.size !== statuses.length) {
        throw invalid(
          `\`order\` must list each of the ${statuses.length} statuses of ${space.key} exactly once.`,
          `Current order: ${statuses.map((s) => `"${s.name}"`).join(", ")}.`,
        );
      }
      const before = statuses.map((s) => s.name);
      const after = order.map((s) => s.name);
      if (before.every((n, i) => n === after[i])) return space.id;
      await this.statuses.renumber(
        trx,
        order.map((s) => s.id),
      );
      await this.activity.log(trx, {
        space_id: space.id,
        action: "statuses_reordered",
        summary: `${this.scope.who} reordered the statuses of ${space.key}: ${after.join(" → ")}`,
        changes: { order: [before, after] },
      });
      return space.id;
    });
    return this.spaceService.getSpace(id);
  }

  /** Delete a status. If tasks use it (archived ones included), `move_to` is required and they move there first. */
  async deleteStatus(input: DeleteStatusInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const statuses = await this.statuses.forSpace(trx, space.id);
      const status = this.statuses.find(statuses, input.status, space.key);
      const others = statuses.filter((s) => s.id !== status.id);
      this.checkRequiredCategories(space.key, statuses, others);
      const used = await trx
        .selectFrom("tasks")
        .select(["id", "number", "version", "completed_at"])
        .where("status_id", "=", status.id)
        .orderBy("number")
        .execute();
      let target: StatusesTable | null = null;
      if (used.length) {
        if (!input.move_to) {
          throw invalid(
            `${used.length} task${used.length === 1 ? " uses" : "s use"} status "${status.name}" in ${space.key}.`,
            `Pass \`move_to\` with the status to move them to: ${others.map((s) => `"${s.name}"`).join(", ")}.`,
            { tasks_using_status: used.length },
          );
        }
        const dest = this.statuses.find(others, input.move_to, space.key);
        target = dest;
        const closing = isClosed(dest.category) && !isClosed(status.category);
        const reopening = !isClosed(dest.category) && isClosed(status.category);
        const ts = this.clock.now();
        for (const t of used) {
          await trx
            .updateTable("tasks")
            .set({
              status_id: dest.id,
              updated_at: ts,
              version: t.version + 1,
              ...(closing ? { completed_at: t.completed_at ?? ts, lease_owner: null, lease_expires_at: null } : {}),
              ...(reopening ? { completed_at: null } : {}),
            })
            .where("id", "=", t.id)
            .execute();
          await this.activity.log(trx, {
            task_id: t.id,
            space_id: space.id,
            action: "status_changed",
            summary: `${this.scope.who} moved ${space.key}-${t.number} from "${status.name}" to "${dest.name}" (status "${status.name}" was deleted)`,
            changes: { status: [status.name, dest.name] },
          });
        }
      }
      await trx.deleteFrom("statuses").where("id", "=", status.id).execute();
      await this.statuses.renumber(
        trx,
        others.map((s) => s.id),
      );
      await this.activity.log(trx, {
        space_id: space.id,
        action: "status_deleted",
        summary:
          `${this.scope.who} deleted status "${status.name}" from ${space.key}` +
          (target ? ` and moved ${used.length} task${used.length === 1 ? "" : "s"} to "${target.name}"` : ""),
        changes: { status: [status.name, null] },
      });
      return space.id;
    });
    return this.spaceService.getSpace(id);
  }

  private checkStatusName(statuses: StatusesTable[], raw: string, spaceKey: string, selfId?: string): string {
    const name = raw.trim();
    if (!name) throw invalid("Status name can't be empty.", 'Pass a short name such as "In QA".');
    if (name.length > 40) throw invalid("Status name is too long (max 40 characters).", "Use a short name and put details in `description`.");
    const clash = statuses.find((s) => s.id !== selfId && s.name.toLowerCase() === name.toLowerCase());
    if (clash) {
      throw new TaskerError("CONFLICT", `${spaceKey} already has a status named "${clash.name}".`, "Status names are unique per space (ignoring case); pick another name.");
    }
    return name;
  }

  /**
   * A space must not lose its last todo, in_progress or done status: creating tasks, claiming and
   * `status: "done"` resolve through those categories. Only categories the space had before are
   * enforced, so older spaces created without one of them stay editable.
   */
  private checkRequiredCategories(spaceKey: string, before: Pick<StatusesTable, "category">[], after: Pick<StatusesTable, "category">[]) {
    for (const c of REQUIRED_CATEGORIES) {
      if (before.some((s) => s.category === c) && !after.some((s) => s.category === c)) {
        throw invalid(`${spaceKey} must keep at least one "${c}" status.`, `Add another "${c}" status first, then retry.`);
      }
    }
  }

  /**
   * Keep completed_at consistent when a status's category flips between open and closed:
   * closing stamps tasks that weren't completed yet (and drops their leases), reopening clears it.
   */
  private async syncCompletion(db: Db, statusId: string, wasClosed: boolean, nowClosed: boolean): Promise<number> {
    if (wasClosed === nowClosed) return 0;
    const res = nowClosed
      ? await db
          .updateTable("tasks")
          .set({ completed_at: this.clock.now(), lease_owner: null, lease_expires_at: null })
          .where("status_id", "=", statusId)
          .where("completed_at", "is", null)
          .executeTakeFirst()
      : await db.updateTable("tasks").set({ completed_at: null }).where("status_id", "=", statusId).where("completed_at", "is not", null).executeTakeFirst();
    return Number(res.numUpdatedRows);
  }
}

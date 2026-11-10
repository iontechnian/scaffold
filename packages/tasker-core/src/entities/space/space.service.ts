import type { Clock } from "../../shared/clock.js";
import type { Db } from "../../shared/db.js";
import { invalid, TaskerError } from "../../shared/errors.js";
import type { IdGenerator } from "../../shared/ids.js";
import type { ActivityLogger } from "../activity/activity-logger.js";
import { describeChanges } from "../activity/describe-changes.js";
import type { ActorScope } from "../actor/actor-scope.js";
import { DEFAULT_STATUSES } from "../status/default-statuses.js";
import { isClosed } from "../status/is-closed.js";
import type { SpaceDTO } from "./space.dto.js";
import type { SpaceMapper } from "./space.mapper.js";
import type { SpaceRepository } from "./space.repository.js";
import type { CreateSpaceInput, UpdateSpaceInput } from "./space.shapes.js";
import type { SpacesTable } from "./space.table.js";

export class SpaceService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly mapper: SpaceMapper,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async listSpaces(opts: { include_archived?: boolean } = {}): Promise<SpaceDTO[]> {
    let q = this.db.selectFrom("spaces").selectAll();
    if (!opts.include_archived) q = q.where("archived_at", "is", null);
    const spaces = await q.orderBy("key").execute();
    return Promise.all(spaces.map((s) => this.mapper.toDto(this.db, s)));
  }

  async getSpace(ref: string): Promise<SpaceDTO> {
    return this.mapper.toDto(this.db, await this.spaces.resolve(this.db, ref));
  }

  async createSpace(input: CreateSpaceInput): Promise<SpaceDTO> {
    const statuses = input.statuses ?? DEFAULT_STATUSES;
    const names = new Set<string>();
    for (const s of statuses) {
      const k = s.name.trim().toLowerCase();
      if (names.has(k)) throw invalid(`Duplicate status name "${s.name}".`);
      names.add(k);
    }
    if (statuses.every((s) => isClosed(s.category))) {
      throw invalid("A space needs at least one open (non done/cancelled) status.");
    }

    const space = await this.db.transaction().execute(async (trx) => {
      const key = input.key ? input.key.toUpperCase() : await this.spaces.deriveKey(trx, input.name);
      const clash = await trx.selectFrom("spaces").select("id").where("key", "=", key).executeTakeFirst();
      if (clash) throw new TaskerError("CONFLICT", `Space key "${key}" is already used.`, "Pick another `key`.");

      const ts = this.clock.now();
      const row: SpacesTable = {
        id: this.ids.newId("spc"),
        key,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        next_task_number: 1,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
      };
      await trx.insertInto("spaces").values(row).execute();
      await trx
        .insertInto("statuses")
        .values(
          statuses.map((s, i) => ({
            id: this.ids.newId("sts"),
            space_id: row.id,
            name: s.name.trim(),
            category: s.category,
            color: s.color ?? DEFAULT_STATUSES.find((d) => d.category === s.category)?.color ?? null,
            position: i,
            description: ("description" in s && s.description?.trim()) || null,
          })),
        )
        .execute();
      const lists = input.lists?.length ? input.lists : ["General"];
      for (const [i, name] of lists.entries()) {
        await trx
          .insertInto("lists")
          .values({ id: this.ids.newId("lst"), space_id: row.id, name: name.trim(), description: null, position: i, created_at: ts, updated_at: ts, archived_at: null })
          .execute();
      }
      await this.activity.log(trx, { space_id: row.id, action: "space_created", summary: `${this.scope.who} created space ${key} (${row.name})` });
      return row;
    });
    return this.getSpace(space.id);
  }

  /** Space settings (TASKER-5): rename, describe, archive or unarchive. The key never changes. */
  async updateSpace(input: UpdateSpaceInput): Promise<SpaceDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const patch: Partial<SpacesTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.name !== undefined && input.name.trim() !== space.name) {
        if (!input.name.trim()) throw invalid("Space name can't be empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        patch.name = input.name.trim();
        changes.name = [space.name, patch.name];
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== space.description) {
          patch.description = desc;
          changes.description = [space.description, desc];
        }
      }
      if (input.archived !== undefined && input.archived !== (space.archived_at !== null)) {
        patch.archived_at = input.archived ? this.clock.now() : null;
        changes.archived = [space.archived_at !== null, input.archived];
      }
      if (!Object.keys(changes).length) return space.id;
      await trx.updateTable("spaces").set({ ...patch, updated_at: this.clock.now() }).where("id", "=", space.id).execute();
      const what =
        changes.archived && Object.keys(changes).length === 1
          ? `${input.archived ? "archived" : "unarchived"} space ${space.key}`
          : `updated space ${space.key}: ${describeChanges(changes)}`;
      await this.activity.log(trx, {
        space_id: space.id,
        action: changes.archived ? (input.archived ? "space_archived" : "space_unarchived") : "space_updated",
        summary: `${this.scope.who} ${what}`,
        changes,
      });
      return space.id;
    });
    return this.getSpace(id);
  }
}

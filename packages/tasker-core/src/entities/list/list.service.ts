import { type Clock, invalid, normalizeDate, TaskerError, type IdGenerator, type ActivityLogger, type ActorScope } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { FolderRepository } from "../folder/folder.repository.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { SpacesTable } from "../space/space.table.js";
import { describeListCreate, describeListUpdate } from "./list-activity.js";
import type { ListDTO } from "./list.dto.js";
import type { ListRepository } from "./list.repository.js";
import type { CreateListInput, ListListsInput, UpdateListInput } from "./list.shapes.js";
import type { ListsTable } from "./list.table.js";

export class ListService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly lists: ListRepository,
    private readonly folders: FolderRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async createList(input: CreateListInput): Promise<ListDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      await this.assertNameFree(trx, space, input.name.trim());
      const folder = input.folder ? await this.folders.resolve(trx, space, input.folder) : null;
      if (folder) this.folders.assertOpen(folder, space);
      const max = await trx.selectFrom("lists").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
      const ts = this.clock.now();
      const id = this.ids.newId("lst");
      const milestone = input.milestone ?? false;
      const dueAt = normalizeDate(input.due_at, "due_at") ?? null;
      await trx
        .insertInto("lists")
        .values({
          id,
          space_id: space.id,
          name: input.name.trim(),
          description: input.description ?? null,
          folder_id: folder?.id ?? null,
          milestone: milestone ? 1 : 0,
          due_at: dueAt,
          position: Number(max?.p ?? -1) + 1,
          created_at: ts,
          updated_at: ts,
          archived_at: null,
        })
        .execute();
      await this.activity.log(trx, {
        space_id: space.id,
        action: "list_created",
        summary: `${this.scope.who} ${describeListCreate(input.name, space.key, milestone, dueAt, folder?.name ?? null)}`,
      });
      return id;
    });
    return this.lists.dto(this.db, id);
  }

  /**
   * Rename, describe, reorder, archive or restore a list, move it into or out of a folder (TASKER-15),
   * or make it a milestone or a plain list and set its due date (SCAFF-3).
   */
  async updateList(input: UpdateListInput): Promise<ListDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const list = await this.lists.resolve(trx, input.space ? await this.spaces.resolve(trx, input.space) : null, input.list);
      const space = await this.spaces.byId(trx, list.space_id);
      const patch: Partial<ListsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};

      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw invalid("List name is empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        if (name !== list.name) {
          if (name.toLowerCase() !== list.name.toLowerCase()) await this.assertNameFree(trx, space, name);
          patch.name = name;
          changes.name = [list.name, name];
        }
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== list.description) {
          patch.description = desc;
          changes.description = [list.description, desc];
        }
      }
      if (input.folder !== undefined) {
        const folder = input.folder === null ? null : await this.folders.resolve(trx, space, input.folder);
        if (folder) this.folders.assertOpen(folder, space);
        if ((folder?.id ?? null) !== list.folder_id) {
          const from = list.folder_id ? (await this.folders.resolve(trx, space, list.folder_id)).name : null;
          patch.folder_id = folder?.id ?? null;
          changes.folder = [from, folder?.name ?? null];
        }
      }
      if (input.position !== undefined && input.position !== list.position) {
        patch.position = input.position;
        changes.position = [list.position, input.position];
      }
      if (input.milestone !== undefined && input.milestone !== (list.milestone === 1)) {
        patch.milestone = input.milestone ? 1 : 0;
        changes.milestone = [list.milestone === 1, input.milestone];
      }
      if (input.due_at !== undefined) {
        const due = normalizeDate(input.due_at, "due_at") ?? null;
        if (due !== list.due_at) {
          patch.due_at = due;
          changes.due_at = [list.due_at, due];
        }
      }
      if (input.archived !== undefined && input.archived !== (list.archived_at !== null)) {
        patch.archived_at = input.archived ? this.clock.now() : null;
        changes.archived = [list.archived_at !== null, input.archived];
      }

      if (Object.keys(changes).length) {
        await trx.updateTable("lists").set({ ...patch, updated_at: this.clock.now() }).where("id", "=", list.id).execute();
        await this.activity.log(trx, {
          space_id: space.id,
          action: changes.folder && Object.keys(changes).length === 1 ? "list_moved" : "list_updated",
          summary: `${this.scope.who} ${describeListUpdate(list.name, space.key, changes)}`,
          changes,
        });
      }
      return list.id;
    });
    return this.lists.dto(this.db, id);
  }

  /**
   * The space's open lists (those in an archived folder included), or with `archived` only its archived
   * ones (TASKER-44), in position order.
   */
  async listLists(input: ListListsInput): Promise<ListDTO[]> {
    const space = await this.spaces.resolve(this.db, input.space);
    return this.lists.dtosForSpace(this.db, space.id, !!input.archived);
  }

  private async assertNameFree(db: Db, space: SpacesTable, name: string) {
    const dup = await db
      .selectFrom("lists")
      .select("id")
      .where("space_id", "=", space.id)
      .where((eb) => eb(eb.fn("lower", ["name"]), "=", name.toLowerCase()))
      .executeTakeFirst();
    if (dup) throw new TaskerError("CONFLICT", `List "${name}" already exists in ${space.key}.`, `Its id is ${dup.id}.`);
  }
}

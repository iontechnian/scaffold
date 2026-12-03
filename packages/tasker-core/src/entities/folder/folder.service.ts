import { type Clock, describeChanges, invalid, type IdGenerator, type ActivityLogger, type ActorScope } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { ListDTO } from "../list/list.dto.js";
import type { ListRepository } from "../list/list.repository.js";
import type { SpaceRepository } from "../space/space.repository.js";
import type { FolderDTO } from "./folder.dto.js";
import type { FolderRepository } from "./folder.repository.js";
import type { CreateFolderInput, ListFoldersInput, UpdateFolderInput } from "./folder.shapes.js";
import type { FoldersTable } from "./folder.table.js";

/**
 * Folders (TASKER-15): an optional level between a space and its lists. Archiving a folder hides it
 * and its lists from overviews; the lists and their tasks are untouched.
 */
export class FolderService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly spaces: SpaceRepository,
    private readonly folders: FolderRepository,
    private readonly lists: ListRepository,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async createFolder(input: CreateFolderInput): Promise<FolderDTO> {
    const name = input.name.trim();
    if (!name) throw invalid("Folder name is empty.", 'Pass a short name such as "Releases".');
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      await this.folders.assertNameFree(trx, space, name);
      const max = await trx.selectFrom("folders").select((eb) => eb.fn.max("position").as("p")).where("space_id", "=", space.id).executeTakeFirst();
      const ts = this.clock.now();
      const row: FoldersTable = {
        id: this.ids.newId("fol"),
        space_id: space.id,
        name,
        description: input.description?.trim() || null,
        position: Number(max?.p ?? -1) + 1,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
      };
      await trx.insertInto("folders").values(row).execute();
      await this.activity.log(trx, { space_id: space.id, action: "folder_created", summary: `${this.scope.who} created folder "${name}" in ${space.key}` });
      return row.id;
    });
    return this.dto(this.db, id);
  }

  async updateFolder(input: UpdateFolderInput): Promise<FolderDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const space = await this.spaces.resolve(trx, input.space);
      const folder = await this.folders.resolve(trx, space, input.folder);
      const patch: Partial<FoldersTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};

      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw invalid("Folder name is empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        if (name !== folder.name) {
          if (name.toLowerCase() !== folder.name.toLowerCase()) await this.folders.assertNameFree(trx, space, name);
          patch.name = name;
          changes.name = [folder.name, name];
        }
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== folder.description) {
          patch.description = desc;
          changes.description = [folder.description, desc];
        }
      }
      if (input.position !== undefined && input.position !== folder.position) {
        patch.position = input.position;
        changes.position = [folder.position, input.position];
      }
      if (input.archived !== undefined && input.archived !== (folder.archived_at !== null)) {
        patch.archived_at = input.archived ? this.clock.now() : null;
        changes.archived = [folder.archived_at !== null, input.archived];
      }

      if (Object.keys(changes).length) {
        await trx.updateTable("folders").set({ ...patch, updated_at: this.clock.now() }).where("id", "=", folder.id).execute();
        const onlyArchive = changes.archived && Object.keys(changes).length === 1;
        await this.activity.log(trx, {
          space_id: space.id,
          action: onlyArchive ? (input.archived ? "folder_archived" : "folder_unarchived") : "folder_updated",
          summary: `${this.scope.who} ${onlyArchive ? `${input.archived ? "archived" : "restored"} folder "${folder.name}" in ${space.key}` : `updated folder "${folder.name}" in ${space.key}: ${describeChanges(changes)}`}`,
          changes,
        });
      }
      return folder.id;
    });
    return this.dto(this.db, id);
  }

  /**
   * The space's open folders, or with `archived` only its archived ones (TASKER-44), each with its
   * non-archived lists. Three queries however many folders there are.
   */
  async listFolders(input: ListFoldersInput): Promise<FolderDTO[]> {
    const space = await this.spaces.resolve(this.db, input.space);
    const rows = await this.db
      .selectFrom("folders")
      .selectAll()
      .where("space_id", "=", space.id)
      .where("archived_at", input.archived ? "is not" : "is", null)
      .orderBy("position")
      .orderBy("id")
      .execute();
    if (!rows.length) return [];
    const lists = await this.lists.dtosForSpace(this.db, space.id, false);
    return rows.map((f) => toDto(f, space.key, lists.filter((l) => l.folder?.id === f.id)));
  }

  /** One folder with its non-archived lists. */
  private async dto(db: Db, id: string): Promise<FolderDTO> {
    const f = await db.selectFrom("folders as f").innerJoin("spaces as s", "s.id", "f.space_id").selectAll("f").select("s.key").where("f.id", "=", id).executeTakeFirstOrThrow();
    const listIds = await db.selectFrom("lists").select("id").where("folder_id", "=", id).where("archived_at", "is", null).orderBy("position").execute();
    return toDto(f, f.key, await Promise.all(listIds.map((l) => this.lists.dto(db, l.id))));
  }
}

function toDto(f: FoldersTable, spaceKey: string, lists: ListDTO[]): FolderDTO {
  return {
    id: f.id,
    space: spaceKey,
    name: f.name,
    description: f.description,
    position: f.position,
    ...(f.archived_at ? { archived: true } : {}),
    lists,
  };
}

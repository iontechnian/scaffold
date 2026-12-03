import type { Db } from "../../shared/db.js";
import type { ListDTO } from "../list/list.dto.js";
import type { SpaceDtoPart } from "../space/space-extensions.js";
import type { SpaceDTO } from "../space/space.dto.js";
import type { SpacesTable } from "../space/space.table.js";
import type { TaskQueryExtension } from "../task/task-extensions.js";
import type { FolderDTO } from "./folder.dto.js";
import type { FolderRepository } from "./folder.repository.js";

/** query_tasks / claim_task `folder`: only tasks whose list sits in that folder. */
export class FolderQueryFilter implements TaskQueryExtension {
  constructor(private readonly folders: FolderRepository) {}

  filter: NonNullable<TaskQueryExtension["filter"]> = async (db, q, input, space) => {
    if (!input.folder) return q;
    const folder = await this.folders.resolve(db, space, input.folder);
    return q.where("t.list_id", "in", (eb) => eb.selectFrom("lists").select("lists.id").where("lists.folder_id", "=", folder.id));
  };
}

/**
 * SpaceDTO.folders: the space's non-archived folders with their lists, which leave `lists`. Lists
 * in an archived folder are hidden with it. A space without folders gets no `folders` key at all,
 * so it looks exactly as before.
 */
export class FoldersSpacePart implements SpaceDtoPart {
  constructor(private readonly folders: FolderRepository) {}

  async part(db: Db, space: SpacesTable, base: SpaceDTO): Promise<Partial<SpaceDTO>> {
    const all = await this.folders.forSpace(db, space.id, true);
    if (!all.length) return {};
    const placed = await db.selectFrom("lists").select(["id", "folder_id"]).where("space_id", "=", space.id).where("folder_id", "is not", null).execute();
    const folderOf = new Map(placed.map((l) => [l.id, l.folder_id!]));
    const byId = new Map(all.map((f) => [f.id, f]));
    const inFolder = (folderId: string) => (l: ListDTO) => folderOf.get(l.id) === folderId;
    const folders: FolderDTO[] = all
      .filter((f) => !f.archived_at)
      .map((f) => ({
        id: f.id,
        space: space.key,
        name: f.name,
        description: f.description,
        position: f.position,
        lists: base.lists.filter(inFolder(f.id)).map((l) => ({ ...l, folder: { id: f.id, name: f.name } })),
      }));
    return { lists: base.lists.filter((l) => !byId.has(folderOf.get(l.id) ?? "")), folders };
  }
}

import type { Db } from "../../shared/db.js";
import type { SpaceDtoPart } from "../space/space-extensions.js";
import type { SpaceDTO } from "../space/space.dto.js";
import type { SpacesTable } from "../space/space.table.js";
import type { ListRepository } from "./list.repository.js";

/** SpaceDTO.archived_lists (TASKER-44): the number of archived lists, left out when there are none. */
export class ArchivedListsSpacePart implements SpaceDtoPart {
  constructor(private readonly lists: ListRepository) {}

  async part(db: Db, space: SpacesTable): Promise<Partial<SpaceDTO>> {
    const n = await this.lists.archivedCount(db, space.id);
    return n ? { archived_lists: n } : {};
  }
}

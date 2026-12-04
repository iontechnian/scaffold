import type { Db } from "../../shared/db.js";
import type { SpaceDtoPart } from "../space/space-extensions.js";
import type { SpaceDTO } from "../space/space.dto.js";
import type { SpacesTable } from "../space/space.table.js";
import type { ListRepository } from "./list.repository.js";
import { withMilestoneProgress } from "./milestone-progress.js";

/** SpaceDTO.archived_lists (TASKER-44): the number of archived lists, left out when there are none. */
export class ArchivedListsSpacePart implements SpaceDtoPart {
  constructor(private readonly lists: ListRepository) {}

  async part(db: Db, space: SpacesTable): Promise<Partial<SpaceDTO>> {
    const n = await this.lists.archivedCount(db, space.id);
    return n ? { archived_lists: n } : {};
  }
}

/**
 * SpaceDTO.lists[].progress (SCAFF-3): fills the milestone lists' progress in one query. Registered
 * before `FoldersSpacePart`, so lists that move into a folder keep it.
 */
export class MilestoneProgressSpacePart implements SpaceDtoPart {
  async part(db: Db, _space: SpacesTable, base: SpaceDTO): Promise<Partial<SpaceDTO>> {
    return base.lists.some((l) => l.milestone) ? { lists: await withMilestoneProgress(db, base.lists) } : {};
  }
}

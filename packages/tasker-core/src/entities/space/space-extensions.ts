import type { Db } from "../../shared/db.js";
import type { SpaceDTO } from "./space.dto.js";
import type { SpacesTable } from "./space.table.js";

/**
 * Lets another entity add its part of a SpaceDTO (custom fields add `fields`). Registered in the
 * container, so a new entity doesn't edit the space mapper.
 */
export interface SpaceDtoPart {
  part(db: Db, space: SpacesTable): Promise<Partial<SpaceDTO>>;
}

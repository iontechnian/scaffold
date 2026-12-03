import type { Db } from "../../shared/db.js";
import type { SpaceDTO } from "./space.dto.js";
import type { SpacesTable } from "./space.table.js";

/**
 * Lets another entity add its part of a SpaceDTO (custom fields add `fields`). Registered in the
 * container, so a new entity doesn't edit the space mapper. Parts run in order, each seeing the DTO
 * built so far (`base`); a part may also replace a field, as folders take their lists out of `lists`.
 */
export interface SpaceDtoPart {
  part(db: Db, space: SpacesTable, base: SpaceDTO): Promise<Partial<SpaceDTO>>;
}

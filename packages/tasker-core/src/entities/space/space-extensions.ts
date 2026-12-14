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

/**
 * Lets another module act when an archived space is unarchived, inside the same transaction
 * (GitHub: `RelistOnUnarchive` asks the space's repo to list its open PRs again on the next sync
 * pass, since PRs naming the space's tasks weren't linked while it was archived; decisions.md D65,
 * GH-19). Supplied as `TaskerNeeds.spaceUnarchiveHooks`, matched structurally, so Tasker never
 * imports the contributing module (D62). Hooks run after the space's row is updated and use only
 * `db`, the transaction.
 */
export interface SpaceUnarchiveHook {
  unarchived(db: Db, space: SpacesTable): Promise<void>;
}

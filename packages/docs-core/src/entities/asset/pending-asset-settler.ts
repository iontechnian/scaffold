import type { Db } from "../../shared/db.js";
import type { AssetsTable } from "./asset.table.js";

/**
 * Settles pending assets as they are read: one whose upload URL expired unused is recorded as
 * `failed` (docs/suite/docs.md §4). Implemented by the upload entity (`UploadExpiry`), which knows
 * the uploads and logs the change; `AssetRepository` takes one through its constructor, so the
 * asset entity doesn't import the upload entity's behaviour.
 */
export interface PendingAssetSettler {
  /** The rows as they are after settling, in the same order. */
  settle(db: Db, rows: AssetsTable[]): Promise<AssetsTable[]>;
}

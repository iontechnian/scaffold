import { notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetIdOf } from "./asset-uri.js";
import type { AssetsTable } from "./asset.table.js";

/** Asset lookups other services reuse (file docs, the AssetPort). Stateless; every method takes the executor. */
export class AssetRepository {
  /** By link (`asset://ast_...`) or id; NOT_FOUND otherwise, VALIDATION for anything else. */
  async resolve(db: Db, ref: string): Promise<AssetsTable> {
    const id = assetIdOf(ref);
    const row = await db.selectFrom("assets").selectAll().where("id", "=", id).executeTakeFirst();
    if (!row) throw notFound(`Asset "${ref.trim()}"`, "Use an asset link that create_asset (or get_doc on a file doc) returned; asset links are asset://ast_....");
    return row;
  }

  /** The rows of these ids that exist (one query per call; callers chunk long lists). */
  async byIds(db: Db, ids: readonly string[]): Promise<Map<string, AssetsTable>> {
    if (!ids.length) return new Map();
    const rows = await db.selectFrom("assets").selectAll().where("id", "in", [...new Set(ids)]).execute();
    return new Map(rows.map((r) => [r.id, r]));
  }
}

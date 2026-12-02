import { notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetIdOf } from "./asset-uri.js";
import type { AssetsTable } from "./asset.table.js";
import type { PendingAssetSettler } from "./pending-asset-settler.js";

/** What storing an asset's bytes found out about them: the columns a `ready` asset fills in. */
export interface StoredContent {
  sha256: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

/**
 * Asset lookups other services reuse (file docs, the AssetPort, uploads). Stateless; every method
 * takes the executor.
 *
 * With a settler (the container passes the upload entity's `UploadExpiry`), every read settles
 * pending assets first: one whose upload URL expired unused is marked `failed`, with an activity
 * entry, as it is read (docs/suite/docs.md §4), so no background job is needed.
 */
export class AssetRepository {
  constructor(private readonly settler: PendingAssetSettler | null = null) {}

  /** By link (`asset://ast_...`) or id; NOT_FOUND otherwise, VALIDATION for anything else. */
  async resolve(db: Db, ref: string): Promise<AssetsTable> {
    const id = assetIdOf(ref);
    const row = await db.selectFrom("assets").selectAll().where("id", "=", id).executeTakeFirst();
    if (!row) throw notFound(`Asset "${ref.trim()}"`, "Use an asset link that create_asset, request_upload or get_doc (on a file doc) returned; asset links are asset://ast_....");
    return (await this.settle(db, [row]))[0]!;
  }

  /** The rows of these ids that exist (one query per call; callers chunk long lists). */
  async byIds(db: Db, ids: readonly string[]): Promise<Map<string, AssetsTable>> {
    if (!ids.length) return new Map();
    const rows = await db.selectFrom("assets").selectAll().where("id", "in", [...new Set(ids)]).execute();
    return new Map((await this.settle(db, rows)).map((r) => [r.id, r]));
  }

  async insert(db: Db, row: AssetsTable): Promise<void> {
    await db.insertInto("assets").values(row).execute();
  }

  /**
   * Fills in a pending asset's content and makes it `ready`. A `failed` one is filled too: its upload
   * began before the URL expired (the upload service checks that), but a reader marked it failed
   * while the bytes were still arriving.
   */
  async markReady(db: Db, id: string, content: StoredContent): Promise<void> {
    await db.updateTable("assets").set({ ...content, status: "ready" }).where("id", "=", id).where("status", "in", ["pending", "failed"]).execute();
  }

  private async settle(db: Db, rows: AssetsTable[]): Promise<AssetsTable[]> {
    return this.settler && rows.some((r) => r.status === "pending") ? this.settler.settle(db, rows) : rows;
  }
}

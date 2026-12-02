import { type Clock, notFound, systemClock } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetIdOf } from "./asset-uri.js";
import type { AssetsTable } from "./asset.table.js";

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
 * Every read settles expired uploads first: a `pending` asset whose upload URL expired unused is
 * marked `failed` as it is read (docs/suite/docs.md §4), so no background job is needed. The clock
 * decides what has expired; the port, which has no scope, uses the system clock.
 */
export class AssetRepository {
  constructor(private readonly clock: Clock = systemClock) {}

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

  /** Marks the pending rows among `rows` whose upload expired unused as `failed`, and returns the rows as they now are. */
  private async settle(db: Db, rows: AssetsTable[]): Promise<AssetsTable[]> {
    const pending = rows.filter((r) => r.status === "pending").map((r) => r.id);
    if (!pending.length) return rows;
    const expired = await db
      .selectFrom("uploads")
      .select("asset_id")
      .where("asset_id", "in", pending)
      .where("completed_at", "is", null)
      .where("expires_at", "<=", this.clock.now())
      .execute();
    if (!expired.length) return rows;
    const ids = new Set(expired.map((u) => u.asset_id));
    await db.updateTable("assets").set({ status: "failed" }).where("id", "in", [...ids]).where("status", "=", "pending").execute();
    return rows.map((r) => (ids.has(r.id) ? { ...r, status: "failed" as const } : r));
  }
}

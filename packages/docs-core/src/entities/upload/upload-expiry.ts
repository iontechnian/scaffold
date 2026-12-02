import { ActorScope, type Clock } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetUri } from "../asset/asset-uri.js";
import type { AssetsTable } from "../asset/asset.table.js";
import type { PendingAssetSettler } from "../asset/pending-asset-settler.js";
import type { ActivityLoggerFor } from "./upload.service.js";
import type { UploadRepository } from "./upload.repository.js";

/**
 * Records expired uploads as they are read (docs/suite/docs.md §4, no background job): a pending
 * asset whose URL expired unused becomes `failed`, logged as `asset_upload_expired` under the
 * asset's link and attributed to whoever requested the upload (and its `via`), like the PUT would
 * have been. Only rows the guarded update actually changed are logged; rows are then read again, so
 * an upload that completed in between comes back `ready`, not `failed`.
 */
export class UploadExpiry implements PendingAssetSettler {
  constructor(
    private readonly uploads: UploadRepository,
    private readonly activityFor: ActivityLoggerFor,
    private readonly clock: Clock,
  ) {}

  async settle(db: Db, rows: AssetsTable[]): Promise<AssetsTable[]> {
    const pending = rows.filter((r) => r.status === "pending").map((r) => r.id);
    const expired = await this.uploads.expiredUnused(db, pending, this.clock.now());
    if (!expired.length) return rows;
    // An explicit activity subject must be logged inside a transaction (ActivityLogger), so reuse
    // the caller's or open one.
    const settle = async (trx: Db) => {
      for (const upload of expired) {
        const res = await trx.updateTable("assets").set({ status: "failed" }).where("id", "=", upload.asset_id).where("status", "=", "pending").executeTakeFirst();
        if (Number(res.numUpdatedRows) !== 1) continue; // completed (or settled) by another request meanwhile
        const requester = new ActorScope(await this.uploads.requester(trx, upload), upload.via);
        const filename = rows.find((r) => r.id === upload.asset_id)!.filename;
        await this.activityFor(requester).log(trx, {
          subject: assetUri(upload.asset_id),
          action: "asset_upload_expired",
          summary: `The upload URL for ${filename} expired unused (requested by ${requester.who} at ${upload.created_at}); the asset has no content`,
        });
      }
      const ids = expired.map((u) => u.asset_id);
      return new Map((await trx.selectFrom("assets").selectAll().where("id", "in", ids).execute()).map((r) => [r.id, r]));
    };
    const fresh = db.isTransaction ? await settle(db) : await db.transaction().execute(settle);
    return rows.map((r) => fresh.get(r.id) ?? r);
  }
}

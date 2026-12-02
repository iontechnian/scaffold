import { type Actor, type ActorKind, notFound } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { uploadSecretMatches } from "./upload-secret.js";
import type { UploadsTable } from "./upload.table.js";

const NO_SUCH_UPLOAD = () =>
  notFound("No upload matches this URL", "Use the upload_url (or command) exactly as request_upload returned it, including its ?t=... part; if you lost it, call request_upload again.");

/** Upload lookups. Stateless; every method takes the executor. */
export class UploadRepository {
  async insert(db: Db, row: UploadsTable): Promise<void> {
    await db.insertInto("uploads").values(row).execute();
  }

  /**
   * The upload with this id whose secret is `secret`. NOT_FOUND alike for an unknown id and a wrong
   * secret, so the URL's id alone tells a caller nothing.
   */
  async bySecret(db: Db, id: string, secret: string): Promise<UploadsTable> {
    const row = /^upl_[0-9a-z]+$/.test(id) ? await db.selectFrom("uploads").selectAll().where("id", "=", id).executeTakeFirst() : undefined;
    if (!row || !secret || !uploadSecretMatches(secret, row.token_hash)) throw NO_SUCH_UPLOAD();
    return row;
  }

  /** The uploads of these assets whose URL expired (`expires_at <= now`) without being used. */
  async expiredUnused(db: Db, assetIds: readonly string[], now: string): Promise<UploadsTable[]> {
    if (!assetIds.length) return [];
    return db.selectFrom("uploads").selectAll().where("asset_id", "in", [...new Set(assetIds)]).where("completed_at", "is", null).where("expires_at", "<=", now).execute();
  }

  /** Marks the upload used; false when another request completed it first. */
  async complete(db: Db, id: string, now: string): Promise<boolean> {
    const res = await db.updateTable("uploads").set({ completed_at: now }).where("id", "=", id).where("completed_at", "is", null).executeTakeFirst();
    return Number(res.numUpdatedRows) === 1;
  }

  /** Who requested the upload, as the actor its completion is attributed to. */
  async requester(db: Db, upload: UploadsTable): Promise<Actor> {
    const row = await db.selectFrom("actors").select(["id", "kind", "display_name"]).where("id", "=", upload.created_by).executeTakeFirst();
    return row ? { id: row.id, kind: row.kind as ActorKind, display_name: row.display_name } : { id: upload.created_by, kind: "human", display_name: null };
  }
}

import { type ActivityLogger, ActorScope, type Clock, type IdGenerator, invalid, ScaffoldError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetFilename } from "../asset/asset-filename.js";
import { formatBytes, maxUploadBytes } from "../asset/asset-limits.js";
import { assetUri } from "../asset/asset-uri.js";
import { toAssetDto } from "../asset/asset-view.js";
import type { AssetDTO } from "../asset/asset.dto.js";
import type { AssetRepository } from "../asset/asset.repository.js";
import type { AssetService } from "../asset/asset.service.js";
import type { AssetsTable } from "../asset/asset.table.js";
import { mediaTypeFor, type MediaType } from "../asset/media-type.js";
import { hashUploadSecret, newUploadSecret } from "./upload-secret.js";
import { publicBaseUrl, UPLOAD_TTL_MINUTES, uploadCommand, uploadPath } from "./upload-url.js";
import type { RequestUploadsDTO, UploadTicketDTO } from "./upload.dto.js";
import type { UploadRepository } from "./upload.repository.js";
import type { RequestUploadInput } from "./upload.shapes.js";
import type { UploadsTable } from "./upload.table.js";

/** Builds an activity logger for another actor: an upload's PUT is logged as whoever requested it. */
export type ActivityLoggerFor = (scope: ActorScope) => ActivityLogger;

/** What the HTTP layer knows about an upload's body before reading it. */
export interface UploadBodyInfo {
  /** The request's Content-Length, when it sent one. */
  contentLength?: number | null;
}

/**
 * Agent uploads through one-time URLs (docs/suite/docs.md §4, decisions.md D9). `requestUploads`
 * creates a `pending` asset per file and a URL whose secret is stored only as its hash; `complete`
 * takes the PUT to that URL: it checks the secret, expiry and single use, stores the bytes through
 * `AssetService.receive` (size limit, type check, dimensions) and makes the asset `ready`, logging
 * one entry as the actor who requested the upload. A PUT that fails (wrong type, too large, cut
 * off) uses nothing up: the URL works until it expires or a PUT succeeds. Pending assets whose URL
 * expires unused become `failed` when next read (`AssetRepository`).
 */
export class UploadService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly assetRepo: AssetRepository,
    private readonly uploads: UploadRepository,
    private readonly assets: AssetService,
    private readonly activity: ActivityLogger,
    private readonly activityFor: ActivityLoggerFor,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /**
   * Upload URLs for up to 20 files. `requestOrigin` is the origin the caller reached the server at
   * (`http://host:port`), used unless `SCAFFOLD_PUBLIC_URL` is set; null when the request didn't carry it.
   */
  async requestUploads(input: RequestUploadInput, requestOrigin: string | null): Promise<RequestUploadsDTO> {
    const base = publicBaseUrl(requestOrigin);
    const max = maxUploadBytes();
    const files = input.files.map((f) => {
      const filename = assetFilename(f.filename);
      const type: MediaType = mediaTypeFor(f.media_type, filename);
      if (f.size_bytes !== undefined && f.size_bytes > max) {
        throw invalid(`${filename} is ${formatBytes(f.size_bytes)}, larger than ${formatBytes(max)}, the most the server stores.`, "Leave that file out (or compress or trim it) and request the others; an admin can raise SCAFFOLD_MAX_UPLOAD_MB.");
      }
      return { filename, type, title: f.title?.trim() || null };
    });
    const now = this.clock.now();
    const expires_at = new Date(Date.parse(now) + UPLOAD_TTL_MINUTES * 60_000).toISOString();
    const tickets: UploadTicketDTO[] = [];
    await this.db.transaction().execute(async (trx) => {
      for (const f of files) {
        const asset: AssetsTable = {
          id: this.ids.newId("ast"),
          sha256: null,
          size_bytes: null,
          media_type: f.type,
          filename: f.filename,
          title: f.title,
          width: null,
          height: null,
          duration_ms: null,
          status: "pending",
          created_by: this.scope.actor.id,
          created_at: now,
        };
        const secret = newUploadSecret();
        const upload: UploadsTable = {
          id: this.ids.newId("upl"),
          token_hash: hashUploadSecret(secret),
          asset_id: asset.id,
          max_bytes: max,
          media_type: f.type,
          expires_at,
          completed_at: null,
          created_by: this.scope.actor.id,
          via: this.scope.via,
          created_at: now,
        };
        await this.assetRepo.insert(trx, asset);
        await this.uploads.insert(trx, upload);
        await this.activity.log(trx, {
          subject: assetUri(asset.id),
          action: "asset_created",
          summary: `${this.scope.who} requested an upload of ${f.filename} (${f.type})`,
        });
        const url = `${base}${uploadPath(upload.id, secret)}`;
        tickets.push({ uri: assetUri(asset.id), filename: f.filename, media_type: f.type, upload_url: url, command: uploadCommand(f.filename, f.type, url) });
      }
    });
    return { uploads: tickets, expires_at, max_bytes: max };
  }

  /**
   * The PUT to an upload URL: stores `body` as the upload's asset and returns the asset, now
   * `ready`. NOT_FOUND for an unknown id or wrong secret, CONFLICT once used or expired, VALIDATION
   * for content over the limit or not of the requested type.
   */
  async complete(id: string, secret: string, body: AsyncIterable<Uint8Array>, info: UploadBodyInfo = {}): Promise<AssetDTO> {
    const upload = await this.uploads.bySecret(this.db, id, secret);
    const asset = await this.assetRepo.resolve(this.db, upload.asset_id); // marks it failed if the URL expired unused
    if (upload.completed_at !== null) throw this.used(asset);
    if (upload.expires_at <= this.clock.now()) {
      throw new ScaffoldError(
        "CONFLICT",
        `This upload URL for ${asset.filename} expired at ${upload.expires_at}; nothing was stored.`,
        `Call request_upload again for the file and run the new command within ${UPLOAD_TTL_MINUTES} minutes. The old asset (${assetUri(asset.id)}) stays empty; use the new one's link.`,
      );
    }
    if (info.contentLength != null && info.contentLength > upload.max_bytes) {
      throw invalid(`The file is ${formatBytes(info.contentLength)}, larger than ${formatBytes(upload.max_bytes)}, the most the server stores.`, "Send a smaller file (compress or trim it), or ask the server's admin to raise SCAFFOLD_MAX_UPLOAD_MB.");
    }
    const content = await this.assets.receive(upload.media_type as MediaType, body, upload.max_bytes);
    const requester = new ActorScope(await this.uploads.requester(this.db, upload), upload.via);
    const row = await this.db.transaction().execute(async (trx) => {
      if (!(await this.uploads.complete(trx, upload.id, this.clock.now()))) throw this.used(asset);
      await this.assetRepo.markReady(trx, asset.id, content);
      await this.activityFor(requester).log(trx, {
        subject: assetUri(asset.id),
        action: "asset_uploaded",
        summary: `${requester.who} uploaded ${asset.filename} (${asset.media_type}, ${formatBytes(content.size_bytes)})`,
      });
      return this.assetRepo.resolve(trx, asset.id);
    });
    return toAssetDto(row);
  }

  private used(asset: AssetsTable) {
    return new ScaffoldError(
      "CONFLICT",
      `This upload URL was already used: ${asset.filename} is stored as ${assetUri(asset.id)}.`,
      "Use that asset's link. To send another file (or a new version), call request_upload again: each URL takes one file, once.",
    );
  }
}

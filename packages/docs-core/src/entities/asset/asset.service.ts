import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import type { ReadableStream } from "node:stream/web";
import { type ActivityLogger, type ActorScope, type Clock, type IdGenerator, invalid, notFound, ScaffoldError } from "@scaffold/platform-core";
import type { BlobStore, ByteRange } from "../../blob/blob-store.js";
import type { Db } from "../../shared/db.js";
import { formatBytes, MAX_INLINE_TEXT_BYTES, maxUploadBytes } from "./asset-limits.js";
import { assetFilename } from "./asset-filename.js";
import { assetIdOf, assetUri } from "./asset-uri.js";
import { toAssetDto } from "./asset-view.js";
import type { AssetDTO } from "./asset.dto.js";
import type { AssetRepository, StoredContent } from "./asset.repository.js";
import type { CreateAssetFromStreamInput, CreateAssetInput, GetAssetsInput } from "./asset.shapes.js";
import type { UploadFileInput } from "../upload/upload.shapes.js";
import type { AssetsTable } from "./asset.table.js";
import { imageSize } from "./image-size.js";
import { checkMediaType, isTextMediaType, type MediaType, mediaTypeFor, TEXT_MEDIA_TYPES } from "./media-type.js";
import { spool } from "./spool.js";

/** An asset whose bytes are stored: its hash and size are known. */
export type ReadyAsset = AssetDTO & { status: "ready"; sha256: string; size_bytes: number };

/** An asset's bytes, or a range of them, ready to serve. */
export interface AssetContent {
  asset: ReadyAsset;
  body: ReadableStream<Uint8Array>;
}

/**
 * Assets: stored files and their metadata (docs/suite/docs.md §2, §4). The bytes go to the blob
 * store (`DocsRoot.blobs`) under their sha256, once per hash; the row holds the metadata. Content is
 * checked against its declared media type by its first bytes before anything is stored, and image
 * dimensions are read from the header. Every new asset is logged under its link, `asset://ast_...`.
 */
export class AssetService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly assets: AssetRepository,
    private readonly blobs: BlobStore,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async getAsset(ref: string): Promise<AssetDTO> {
    return toAssetDto(await this.assets.resolve(this.db, ref));
  }

  /** Several assets, in the order asked for; links that name no asset are left out (a malformed one is VALIDATION). */
  async getAssets(input: GetAssetsInput): Promise<{ assets: AssetDTO[] }> {
    const ids = input.assets.map(assetIdOf);
    const rows = await this.assets.byIds(this.db, ids);
    return { assets: [...new Set(ids)].flatMap((id) => (rows.has(id) ? [toAssetDto(rows.get(id)!)] : [])) };
  }

  /** A small text file sent inline (`create_asset`): at most 256 KB of UTF-8, in a text media type. */
  async createFromText(input: CreateAssetInput): Promise<AssetDTO> {
    const filename = assetFilename(input.filename);
    const type = mediaTypeFor(input.media_type, filename);
    if (!isTextMediaType(type)) {
      throw invalid(
        `${type} isn't a text type, and only text is sent inline.`,
        `Inline content must be ${TEXT_MEDIA_TYPES.join(", ")}; binary files (images, video, PDF) are uploaded instead of sent inline.`,
      );
    }
    const bytes = new TextEncoder().encode(input.text);
    if (bytes.length > MAX_INLINE_TEXT_BYTES) {
      throw invalid(`The text is ${formatBytes(bytes.length)}; at most ${formatBytes(MAX_INLINE_TEXT_BYTES)} is sent inline.`, "Trim it to the part that matters (e.g. the failing tests and the last lines of the log), or split it into several assets.");
    }
    if (type === "application/json") {
      try {
        JSON.parse(input.text);
      } catch (err) {
        throw invalid(`The text isn't valid JSON: ${(err as Error).message}`, 'Send valid JSON, or declare media_type "text/plain".');
      }
    }
    return this.store({ ...input, filename, media_type: type }, (async function* () {
      yield bytes;
    })());
  }

  /**
   * A file from a stream of bytes, up to `SCAFFOLD_MAX_UPLOAD_MB`: read once (into memory, or a
   * temporary file when large) to hash it and check its type, then stored and recorded as `ready`.
   * Used by uploads (DOCS-6) and anything else that has the bytes.
   */
  async createFromStream(input: CreateAssetFromStreamInput, body: AsyncIterable<Uint8Array>): Promise<AssetDTO> {
    const filename = assetFilename(input.filename);
    return this.store({ ...input, filename, media_type: mediaTypeFor(input.media_type, filename) }, body);
  }

  /** An asset whose bytes can be served (the HTTP layer needs its size and hash first); CONFLICT while it is pending. */
  async getReadyAsset(ref: string): Promise<ReadyAsset> {
    return this.ready(await this.assets.resolve(this.db, ref));
  }

  /**
   * The bytes of a ready asset, or a range of them (`end` inclusive and clamped, as `BlobStore.get`
   * takes it). CONFLICT while the asset is still pending.
   */
  async openContent(ref: string, range?: ByteRange): Promise<AssetContent> {
    const asset = this.ready(await this.assets.resolve(this.db, ref));
    const body = await this.blobs.get(asset.sha256, range);
    if (!body) {
      throw notFound(`The stored content of asset ${asset.id} (${asset.filename})`, "The server's files are missing from its data directory (SCAFFOLD_DATA_DIR); an admin should restore them. Uploading the file again creates a new asset.");
    }
    return { asset, body };
  }

  private ready(row: AssetsTable): ReadyAsset {
    if (row.status === "failed") {
      throw new ScaffoldError("CONFLICT", `Asset ${row.id} (${row.filename}) has no content: its upload expired before the file was sent.`, "Call request_upload again for the file and run the new command within 15 minutes; this asset stays empty.");
    }
    if (row.status !== "ready" || row.sha256 === null || row.size_bytes === null) {
      throw new ScaffoldError("CONFLICT", `Asset ${row.id} (${row.filename}) has no content yet: its upload hasn't finished.`, "Finish the upload (run its upload command), then read it again.");
    }
    return toAssetDto(row) as ReadyAsset;
  }

  private async store(input: { filename: string; media_type: MediaType; title?: string }, source: AsyncIterable<Uint8Array>): Promise<AssetDTO> {
    const title = input.title?.trim() || null;
    // The blob goes in first: a failure after it leaves an unreferenced blob (collected later),
    // never a ready asset without its bytes.
    const content = await this.receive(input.media_type, source, maxUploadBytes());
    const row: AssetsTable = {
      id: this.ids.newId("ast"),
      ...content,
      media_type: input.media_type,
      filename: input.filename,
      title,
      duration_ms: null,
      status: "ready",
      created_by: this.scope.actor.id,
      created_at: this.clock.now(),
    };
    await this.db.transaction().execute(async (trx) => {
      await this.assets.insert(trx, row);
      await this.activity.log(trx, {
        subject: assetUri(row.id),
        action: "asset_created",
        summary: `${this.scope.who} added ${row.filename} (${row.media_type}, ${formatBytes(content.size_bytes)})`,
      });
    });
    return toAssetDto(row);
  }

  /**
   * Reads a file's bytes once (spooled, up to `maxBytes`), checks them against `type` (the first
   * bytes, and for text the whole stream), reads image dimensions and puts them in the blob store.
   * Writes no row: the caller records the result, as a new asset or a pending one's upload.
   */
  async receive(type: MediaType, source: AsyncIterable<Uint8Array>, maxBytes: number): Promise<StoredContent> {
    const isText = isTextMediaType(type);
    const content = await spool(source, maxBytes, { checkText: isText });
    try {
      checkMediaType(type, content.head);
      if (isText && !content.text) {
        throw invalid(
          `The content was declared as ${type} but isn't text throughout: past its start it has NUL bytes or invalid UTF-8.`,
          "Send text as UTF-8 without NUL bytes, or check that you sent the right file; a binary file needs its own media type.",
          { declared: type, detected: "binary" },
        );
      }
      const size = imageSize(type, content.head);
      await this.blobs.put(content.sha256, content.body());
      return { sha256: content.sha256, size_bytes: content.size, width: size?.width ?? null, height: size?.height ?? null };
    } finally {
      await content.dispose();
    }
  }

  /**
   * A file on the machine the server runs on (`upload_file`, stdio only, docs.md §4): `path` is
   * absolute or relative to the server's working directory. Stored like any stream; the filename is
   * the path's last part and gives the media type unless `media_type` is passed.
   */
  async createFromFile(input: UploadFileInput): Promise<AssetDTO> {
    const path = resolve(input.path.trim());
    const info = await stat(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT" || err.code === "ENOTDIR") throw notFound(`File "${path}"`, "Pass the path of an existing file, absolute or relative to the directory the MCP server was started in.");
      throw invalid(`Can't read "${path}": ${err.message}`, "Check the file's permissions, or pass another path.");
    });
    if (!info.isFile()) throw invalid(`"${path}" isn't a regular file.`, "Pass the path of a file, not a directory or device.");
    const max = maxUploadBytes();
    if (info.size > max) {
      throw invalid(`The file is ${formatBytes(info.size)}, larger than ${formatBytes(max)}, the most the server stores.`, "Send a smaller file (compress or trim it), or ask the server's admin to raise SCAFFOLD_MAX_UPLOAD_MB.");
    }
    return this.createFromStream({ filename: basename(path), media_type: input.media_type, title: input.title }, createReadStream(path));
  }
}

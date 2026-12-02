import { assetContentUrl, assetUri } from "./asset-uri.js";
import type { AssetDTO } from "./asset.dto.js";
import type { AssetsTable } from "./asset.table.js";

/** An asset row as its DTO. */
export function toAssetDto(row: AssetsTable): AssetDTO {
  return {
    id: row.id,
    uri: assetUri(row.id),
    media_type: row.media_type,
    size_bytes: row.size_bytes,
    sha256: row.sha256,
    filename: row.filename,
    title: row.title,
    width: row.width,
    height: row.height,
    duration_ms: row.duration_ms,
    status: row.status,
    content_url: assetContentUrl(row.id),
    created_by: row.created_by,
    created_at: row.created_at,
  };
}

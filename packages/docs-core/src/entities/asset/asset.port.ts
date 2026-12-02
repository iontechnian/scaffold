import { chunk, type Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { parseAssetLink } from "./asset-uri.js";
import { toAssetDto } from "./asset-view.js";
import type { AssetDTO } from "./asset.dto.js";
import { AssetRepository } from "./asset.repository.js";
import type { AssetsTable } from "./asset.table.js";

/** What another module learns about an asset through the `AssetPort`: enough to check it and show it. */
export type AssetInfo = Pick<AssetDTO, "uri" | "media_type" | "size_bytes" | "filename" | "title" | "width" | "height" | "status" | "content_url">;

/**
 * Docs' side of the `AssetPort` (docs/suite/platform.md §3): how Tasker's evidence (TASKER-37)
 * checks asset links and reads their metadata without importing docs-core. The port's interface is
 * declared by the module that needs it; this class matches it structurally, and the server's
 * composition (`scaffold-server/src/modules.ts`) passes an instance through that module's needs.
 * Stateless, so one instance serves every scope.
 *
 * `describe` takes a batch of `asset://` links and the caller's executor (a transaction works) and
 * returns an entry per link: its info, or null when no such asset exists. A malformed link is a
 * VALIDATION error, so a typo isn't mistaken for a deleted asset.
 */
export class DocsAssetPort {
  private readonly assets = new AssetRepository();

  async describe(db: PlatformDb<any>, uris: readonly string[]): Promise<Map<string, AssetInfo | null>> {
    const ids = new Map(uris.map((uri) => [uri, parseAssetLink(uri).target]));
    const rows = new Map<string, AssetsTable>();
    for (const part of chunk([...new Set(ids.values())])) for (const [id, row] of await this.assets.byIds(db as Db, part)) rows.set(id, row);
    const out = new Map<string, AssetInfo | null>();
    for (const [uri, id] of ids) {
      const row = rows.get(id);
      if (!row) {
        out.set(uri, null);
        continue;
      }
      const { uri: link, media_type, size_bytes, filename, title, width, height, status, content_url } = toAssetDto(row);
      out.set(uri, { uri: link, media_type, size_bytes, filename, title, width, height, status, content_url });
    }
    return out;
  }
}

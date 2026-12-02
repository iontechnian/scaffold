import { chunk, type LinkResolver, type LinkTarget, type ParsedLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetUri, parseAssetLink } from "./asset-uri.js";

/**
 * `asset://ast_...` links (docs/suite/platform.md §5), registered on `docsModule.links`. An asset's
 * id never changes, so the link is its own stable and readable form; the title is the asset's
 * title, or its filename. One query per 500 links.
 */
export class AssetLinkResolver implements LinkResolver {
  readonly schemes = ["asset"] as const;

  parse(uri: string): ParsedLink {
    return parseAssetLink(uri);
  }

  async describe(db: Db, links: readonly ParsedLink[]): Promise<Map<string, LinkTarget>> {
    const out = new Map<string, LinkTarget>();
    for (const part of chunk([...links])) {
      const ids = [...new Set(part.map((l) => parseAssetLink(l.uri).target))];
      const rows = await db.selectFrom("assets").select(["id", "title", "filename"]).where("id", "in", ids).execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const link of part) {
        const row = byId.get(link.target);
        if (row) out.set(link.uri, { kind: "asset", title: row.title ?? row.filename, stable: assetUri(row.id), readable: assetUri(row.id) });
      }
    }
    return out;
  }
}

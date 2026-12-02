import { invalid, splitLink, type ParsedLink } from "@scaffold/platform-core";

/** An asset id: `ast_` and lowercase base32. */
export const ASSET_ID = /^ast_[0-9a-z]+$/;

/** An asset's link, `asset://ast_...`: its stable and readable form at once (ids never change). */
export const assetUri = (id: string) => `asset://${id}`;

/** Where the server serves an asset's bytes (relative to the server's base URL). */
export const assetContentUrl = (id: string) => `/api/assets/${id}/content`;

const FORMS = 'Use the asset\'s link, e.g. "asset://ast_1m7...", as create_asset or get_doc returned it.';

/** Splits and checks an `asset://` link: an asset id and no fragment. VALIDATION otherwise. */
export function parseAssetLink(uri: string): ParsedLink {
  const link = splitLink(uri);
  if (link.scheme !== "asset" || !ASSET_ID.test(link.target) || link.fragment !== null) throw invalid(`"${uri}" is not an asset link.`, FORMS);
  return link;
}

/** The asset id in a reference: `asset://ast_...` or a bare `ast_...`. */
export function assetIdOf(ref: string): string {
  const r = ref.trim();
  if (ASSET_ID.test(r)) return r;
  if (r.includes("://")) return parseAssetLink(r).target;
  throw invalid(`"${ref}" is not an asset.`, FORMS);
}

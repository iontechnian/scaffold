/**
 * `pending`: created, its bytes not uploaded yet (DOCS-6); `ready`: its bytes are stored and can be
 * served; `failed`: its upload expired before it finished (recorded when the asset is next read), so
 * it never gets content.
 */
export const ASSET_STATUSES = ["pending", "ready", "failed"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

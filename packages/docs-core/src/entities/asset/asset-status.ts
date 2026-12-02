/** `pending`: created, its bytes not uploaded yet (DOCS-6); `ready`: its bytes are stored and can be served. */
export const ASSET_STATUSES = ["pending", "ready"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

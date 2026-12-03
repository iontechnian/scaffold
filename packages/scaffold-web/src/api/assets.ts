import type { AssetDTO } from "@scaffold/docs-core";
import { enc, req } from "./client";

/**
 * Assets (stored files). Every `content_url` the server returns is signed for about an hour
 * (decisions.md D41), so it goes straight into `<img>`, `<video>` or `fetch` without the token;
 * read the asset again for a fresh one.
 */
export const assetApi = {
  asset: (id: string) => req<AssetDTO>("GET", `/api/assets/${enc(id)}`),
  /** Several at once (at most 100), e.g. the images a page embeds; missing ones are left out. */
  assets: (ids: readonly string[]) => req<{ assets: AssetDTO[] }>("GET", `/api/assets?ids=${ids.map(enc).join(",")}`),
};

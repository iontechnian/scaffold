import { createAssetShape, getAssetsShape } from "@scaffold/docs-core";
import { z } from "zod";
import type { App } from "../env.js";
import { contentHeaders, etagOf, notModified, requestedRange } from "../asset-content.js";
import { body } from "./body.js";

/**
 * Assets: metadata (`GET /api/assets/:id`, or several with `GET /api/assets?ids=ast_a,ast_b`), text files sent inline (`POST /api/assets`, as MCP's
 * create_asset) and the bytes (`GET /api/assets/:id/content`, with ETag, caching and ranges; the
 * HTTP rules are in `../asset-content.ts`). `:id` is an asset id (`ast_...`).
 */
export function registerAssetRoutes(app: App) {
  app.post("/api/assets", async (c) => c.json(await c.get("svc").services.assets.createFromText(await body(c, createAssetShape)), 201));
  app.get("/api/assets", async (c) =>
    c.json(await c.get("svc").services.assets.getAssets(z.object(getAssetsShape).parse({ assets: (c.req.query("ids") ?? "").split(",").filter(Boolean) }))),
  );
  app.get("/api/assets/:id", async (c) => c.json(await c.get("svc").services.assets.getAsset(c.req.param("id"))));
  app.get("/api/assets/:id/content", async (c) => {
    const assets = c.get("svc").services.assets;
    const asset = await assets.getReadyAsset(c.req.param("id")); // CONFLICT (409) while its upload is pending
    const etag = etagOf(asset.sha256);
    const size = asset.size_bytes;
    const headers = contentHeaders(asset, c.req.header("sec-fetch-dest"));
    if (notModified(c.req.header("if-none-match"), etag)) return c.body(null, 304, headers);
    const range = requestedRange(c.req.header("range"), c.req.header("if-range"), etag, size);
    if (range === "unsatisfiable") return c.body(null, 416, { ...headers, "content-range": `bytes */${size}` });
    const status = range ? 206 : 200;
    const length = range ? range.end! - range.start + 1 : size;
    const sized = { ...headers, "content-length": String(length), ...(range ? { "content-range": `bytes ${range.start}-${range.end}/${size}` } : {}) };
    // HEAD gets the same headers without opening the blob (Hono runs GET handlers for HEAD and drops the body).
    if (c.req.method === "HEAD") return c.body(null, status, sized);
    const { body: stream } = await assets.openContent(asset.id, range ?? undefined);
    // A client that goes away mid-download releases the blob's file handle (node-server also cancels on close).
    c.req.raw.signal.addEventListener("abort", () => void stream.cancel().catch(() => {}), { once: true });
    return c.body(stream as unknown as ReadableStream, status, sized);
  });
}

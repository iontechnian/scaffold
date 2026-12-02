import { requestUploadShape } from "@scaffold/docs-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Uploads (docs/suite/docs.md §4, §6). `POST /api/uploads` asks for one-time upload URLs, as MCP's
 * request_upload does (the web app uses the same flow). `PUT /api/uploads/:id?t=<secret>` takes the
 * bytes: it is the one /api route without a bearer token (the URL's secret is its credential, see
 * `index.ts`), so `c.get("svc")` is the server's base handle there and the upload service attributes
 * the upload to whoever requested it. The body is streamed, never buffered whole.
 */
export function registerUploadRoutes(app: App) {
  app.post("/api/uploads", async (c) => c.json(await c.get("svc").services.uploads.requestUploads(await body(c, requestUploadShape), new URL(c.req.url).origin), 201));
  app.put("/api/uploads/:id", async (c) => {
    const length = c.req.header("content-length");
    const stream = c.req.raw.body ?? emptyBody();
    const asset = await c.get("svc").services.uploads.complete(c.req.param("id"), c.req.query("t") ?? "", stream as unknown as AsyncIterable<Uint8Array>, {
      contentLength: length && /^\d+$/.test(length) ? Number(length) : null,
    });
    return c.json(asset);
  });
}

async function* emptyBody(): AsyncIterable<Uint8Array> {}

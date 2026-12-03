import { createMiddleware } from "hono/factory";
import { CONTENT_PATH, type ContentUrlSigner } from "./content-url-signer.js";
import type { Env } from "./env.js";

/**
 * Signs the content URLs in /api responses (decisions.md D41): every `content_url` field holding an
 * asset's content path (`/api/assets/ast_.../content`), at any depth, gets `?t=<signature>`, so the
 * web app can put it in `<img>` or `<video>` without the bearer token. This covers assets, file docs,
 * attachments and get_task's attachments alike without any module knowing about it. Only JSON
 * responses that mention `content_url` are re-read; MCP (`/mcp`) keeps the plain path, which agents
 * fetch with their token.
 *
 * An asset's content (`GET /api/assets/:id/content`) is never touched: it is the stored bytes, which
 * may well be a JSON file mentioning `content_url`, and must match its sha256 ETag, answer ranges
 * with a slice and stream rather than be buffered.
 */
export function signContentUrls(signer: ContentUrlSigner) {
  return createMiddleware<Env>(async (c, next) => {
    await next();
    if (CONTENT_PATH.test(c.req.path)) return;
    const res = c.res;
    if (!res.headers.get("content-type")?.startsWith("application/json")) return;
    const text = await res.clone().text();
    if (!text.includes('"content_url"')) return;
    const signed = JSON.stringify(JSON.parse(text), (key, value) => (key === "content_url" && typeof value === "string" ? signer.signPath(value) : value));
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    // Clear first: Hono's setter would otherwise copy the old response's headers onto the new one.
    c.res = undefined;
    c.res = new Response(signed, { status: res.status, statusText: res.statusText, headers });
  });
}

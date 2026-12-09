import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { CONTENT_PATH, type ContentSignature, type ContentUrlSigner } from "./content-url-signer.js";
import type { Env } from "./env.js";
import type { ServerScaffold } from "./modules.js";

/**
 * The one /api request that skips authentication: the PUT to a one-time upload URL
 * (`/api/uploads/upl_...?t=<secret>`, docs/suite/docs.md §4 and §6), made by curl without a token;
 * the URL's secret is its credential, checked by the upload service. Only that method and path, so
 * every other route under /api/uploads (and every GET of an upload path) still needs a token.
 */
export const isUploadPut = (c: Context<Env>) => c.req.method === "PUT" && /^\/api\/uploads\/upl_[0-9a-z]+$/.test(c.req.path);

/**
 * The other request that may skip the bearer token: a GET (or HEAD) of one asset's content with a
 * signed `?t=` (decisions.md D41), which the web app's `<img>` and `<video>` make without a token.
 * Null for any other request, so only that method and path are considered; otherwise whether the
 * signature is a valid, unexpired one for that asset id.
 */
export function signedContentRead(c: Context<Env>, signer: ContentUrlSigner): ContentSignature | null {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return null;
  const m = CONTENT_PATH.exec(c.req.path);
  const t = c.req.query("t");
  return m && t !== undefined ? signer.verify(m[1]!, t) : null;
}

/**
 * The auth middleware for /api and /mcp. `token`: every request needs `Authorization: Bearer
 * <token>` and runs as the token's actor. `none`: everyone acts as the base handle's actor, and MCP
 * agents as the X-Tasker-Actor they name. In both modes the upload PUT (`isUploadPut`) runs on the
 * base handle without a token, and in token mode so does a content read with a valid signature
 * (`signedContentRead`); an expired or wrong one falls back to the bearer token.
 */
export function createAuthenticate(svc: ServerScaffold, mode: "none" | "token", signer: ContentUrlSigner) {
  /** Unauthenticated MCP agents in `none` mode identify themselves with an X-Tasker-Actor header. */
  const anonymousAgents = new Map<string, ServerScaffold>();
  return createMiddleware<Env>(async (c, next) => {
    if (isUploadPut(c)) {
      c.set("svc", svc); // the base handle; the upload is attributed to whoever requested it
      return next();
    }
    if (mode === "none") {
      if (c.req.path === "/mcp") {
        const id = c.req.header("x-tasker-actor")?.trim() || "agent";
        let agent = anonymousAgents.get(id);
        if (!agent) anonymousAgents.set(id, (agent = await svc.as({ id, kind: "agent" })));
        c.set("svc", agent);
      } else c.set("svc", svc);
      return next();
    }
    const signed = signedContentRead(c, signer);
    if (signed === "valid") {
      c.set("svc", svc); // the base handle: reading content logs nothing as the caller
      return next();
    }
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    const caller = match ? await svc.authenticate(match[1]!) : null;
    if (!caller) {
      const badLink = signed !== null && !match;
      return c.json(
        {
          error: "UNAUTHORIZED",
          message: badLink ? `This content link is ${signed === "expired" ? "expired" : "not valid for this file"}.` : match ? "Invalid or revoked access token." : "Missing access token.",
          hint: badLink
            ? "Content links last about an hour. Read the doc or asset again (reload the page) for a fresh link, or send `Authorization: Bearer <token>`."
            : "Send `Authorization: Bearer <token>`. An admin issues tokens with: scaffold-admin token create <user>",
        },
        401,
        // no-store: the request may have carried a secret (a token PUT to /api/github/connection), and
        // a refusal is never worth caching.
        { "WWW-Authenticate": 'Bearer realm="scaffold"', "Cache-Control": "no-store" },
      );
    }
    c.set("svc", caller);
    return next();
  });
}

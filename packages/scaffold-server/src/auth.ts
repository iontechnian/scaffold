import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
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
 * The auth middleware for /api and /mcp. `token`: every request needs `Authorization: Bearer
 * <token>` and runs as the token's actor. `none`: everyone acts as the base handle's actor, and MCP
 * agents as the X-Tasker-Actor they name. In both modes the upload PUT (`isUploadPut`) runs on the
 * base handle without a token.
 */
export function createAuthenticate(svc: ServerScaffold, mode: "none" | "token") {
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
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    const caller = match ? await svc.authenticate(match[1]!) : null;
    if (!caller) {
      return c.json(
        {
          error: "UNAUTHORIZED",
          message: match ? "Invalid or revoked access token." : "Missing access token.",
          hint: "Send `Authorization: Bearer <token>`. An admin issues tokens with: scaffold-admin token create <user>",
        },
        401,
        { "WWW-Authenticate": 'Bearer realm="scaffold-tasker"' },
      );
    }
    c.set("svc", caller);
    return next();
  });
}

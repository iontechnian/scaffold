import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { CONTENT_PATH, type ContentSignature, type ContentUrlSigner } from "./content-url-signer.js";
import { csrfRefusal } from "./csrf.js";
import type { Env } from "./env.js";
import type { ServerScaffold } from "./modules.js";
import { clearSessionCookie, sessionCookie, setSessionCookie } from "./session-cookie.js";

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
 * Signing in (`POST /api/session`, decisions.md D87 (2)) comes before any credential, so it runs on
 * the base handle; the session service checks the password. It still needs the CSRF check, so a
 * cross-site form can't sign a browser in as someone else.
 */
export const isSignIn = (c: Context<Env>) => c.req.method === "POST" && c.req.path === "/api/session";

/**
 * The CLI's two calls of a browser sign-in (`scaffold login`, PLAT-22, decisions.md D97): starting a
 * request and polling it, made before the CLI has any credential. They run on the base handle and
 * act as nobody: polling's secret device code is its credential, and the token it may collect is
 * issued for the person who approved the request in the web app. Only these two POSTs; the
 * approval routes beside them need a signed-in person.
 */
export const isCliLoginExchange = (c: Context<Env>) => c.req.method === "POST" && (c.req.path === "/api/cli-login/start" || c.req.path === "/api/cli-login/poll");

/**
 * The auth middleware for /api and /mcp. `token` (decisions.md D87): a bearer token first, and an
 * `Authorization` header that isn't a valid one is a 401 even when a session cookie is present, so a
 * mistake never falls through to another identity; then the session cookie (`/api` only: MCP and
 * scripts use tokens), whose changes must pass the CSRF check (`csrfRefusal`); then a 401. `none`:
 * everyone acts as the base handle's actor, and MCP agents as the X-Tasker-Actor they name. In both
 * modes the upload PUT (`isUploadPut`) runs on the base handle without a token, and in token mode so
 * do signing in (`isSignIn`), the CLI's browser sign-in exchange (`isCliLoginExchange`) and a content read with a valid signature (`signedContentRead`); an
 * expired or wrong signature falls back to the other credentials.
 */
export function createAuthenticate(svc: ServerScaffold, mode: "none" | "token", signer: ContentUrlSigner) {
  /** Unauthenticated MCP agents in `none` mode identify themselves with an X-Tasker-Actor header. */
  const anonymousAgents = new Map<string, ServerScaffold>();
  return createMiddleware<Env>(async (c, next) => {
    if (isUploadPut(c)) {
      c.set("svc", svc); // the base handle; the upload is attributed to whoever requested it
      c.set("auth", { method: "none" });
      return next();
    }
    if (mode === "none") {
      if (c.req.path === "/mcp") {
        const id = c.req.header("x-tasker-actor")?.trim() || "agent";
        let agent = anonymousAgents.get(id);
        if (!agent) anonymousAgents.set(id, (agent = await svc.as({ id, kind: "agent" })));
        c.set("svc", agent);
      } else c.set("svc", svc);
      c.set("auth", { method: "none" });
      return next();
    }
    if (isSignIn(c)) {
      const refused = csrfRefusal(c);
      if (refused) return refused;
      c.set("svc", svc); // the base handle: signing in acts as nobody until the password is checked
      c.set("auth", { method: "none" });
      return next();
    }
    if (isCliLoginExchange(c)) {
      c.set("svc", svc); // the base handle: the CLI has no credential yet
      c.set("auth", { method: "none" });
      return next();
    }
    const signed = signedContentRead(c, signer);
    if (signed === "valid") {
      c.set("svc", svc); // the base handle: reading content logs nothing as the caller
      c.set("auth", { method: "none" });
      return next();
    }
    const header = c.req.header("authorization");
    if (header !== undefined) {
      const match = /^Bearer\s+(\S+)$/i.exec(header);
      const caller = match ? await svc.authenticate(match[1]!) : null;
      if (!caller) {
        return unauthorized(c, match ? "Invalid or revoked access token." : "The Authorization header isn't a bearer token.", "Send `Authorization: Bearer <token>` with an active token (an admin issues them with: scaffold-admin token create <user>), or leave the header out to use your signed-in session.");
      }
      c.set("svc", caller);
      c.set("auth", { method: "token" });
      return next();
    }
    const cookie = c.req.path.startsWith("/api/") ? sessionCookie(c) : undefined;
    if (cookie !== undefined) {
      const found = await svc.authenticateSession(cookie);
      if (!found) {
        clearSessionCookie(c);
        return unauthorized(c, "Your session has expired or was ended.", "Sign in again (POST /api/session with your username and password).");
      }
      const refused = csrfRefusal(c);
      if (refused) return refused;
      if (found.session.renewed) setSessionCookie(c, cookie, found.session.expires_at);
      c.set("svc", found.scaffold);
      c.set("auth", { method: "session", session: cookie, expires_at: found.session.expires_at });
      return next();
    }
    if (signed !== null) {
      return unauthorized(
        c,
        `This content link is ${signed === "expired" ? "expired" : "not valid for this file"}.`,
        "Content links last about an hour. Read the doc or asset again (reload the page) for a fresh link, or send `Authorization: Bearer <token>`.",
      );
    }
    return unauthorized(c, "Missing access token.", "Send `Authorization: Bearer <token>` (an admin issues tokens with: scaffold-admin token create <user>), or sign in to the web app (POST /api/session).");
  });
}

/**
 * A 401. no-store: the request may have carried a secret (a token PUT to /api/github/connection),
 * and a refusal is never worth caching.
 */
function unauthorized(c: Context<Env>, message: string, hint: string) {
  return c.json({ error: "UNAUTHORIZED", message, hint }, 401, { "WWW-Authenticate": 'Bearer realm="scaffold"', "Cache-Control": "no-store" });
}

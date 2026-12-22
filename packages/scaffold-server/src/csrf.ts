import type { Context } from "hono";
import { envName, readEnv } from "@scaffold/platform-core";

/** The header the web client sends on every call; a cross-site form or `<img>` can't (decisions.md D87 (2)). */
export const CSRF_HEADER = "x-scaffold-request";

/** Methods that change nothing, which a cookie-authenticated request may make without the CSRF header. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The origins this server is reached at: the request's own, the one a proxy forwarded, and `SCAFFOLD_PUBLIC_URL`'s. */
function serverOrigins(c: Context): Set<string> {
  const url = new URL(c.req.url);
  const origins = new Set([url.origin]);
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.slice(0, -1);
  const host = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host") || url.host;
  origins.add(`${proto}://${host}`.toLowerCase());
  const configured = readEnv("PUBLIC_URL")?.trim();
  if (configured) {
    try {
      origins.add(new URL(configured).origin);
    } catch {
      // an invalid SCAFFOLD_PUBLIC_URL is reported where uploads use it; it just adds no origin here
    }
  }
  return origins;
}

/**
 * The CSRF check for a request the session cookie authenticates (and for signing in): a request that
 * may change something must carry `X-Scaffold-Request: 1`, and its `Origin`, when present, must be
 * this server's. A 403 response when it fails, null when it passes. Bearer requests skip it.
 */
export function csrfRefusal(c: Context): Response | null {
  if (SAFE_METHODS.has(c.req.method)) return null;
  const refuse = (message: string, hint: string) => c.json({ error: "FORBIDDEN", message, hint }, 403);
  if (c.req.header(CSRF_HEADER) !== "1") {
    return refuse("Missing the X-Scaffold-Request header.", "Requests signed in with the session cookie must come from the scaffold web app, which sends `X-Scaffold-Request: 1`. Scripts should use `Authorization: Bearer <token>` instead.");
  }
  const origin = c.req.header("origin");
  if (origin !== undefined && !serverOrigins(c).has(origin.toLowerCase())) {
    const expected = [...serverOrigins(c)].join(", ");
    return refuse(
      `Cross-origin request from ${origin} refused; this server expects ${expected}.`,
      `If ${origin} is this server's public address (behind a reverse proxy that rewrites Host, such as nginx's default proxy_pass), set ${envName("PUBLIC_URL")}=${origin} on the server, or have the proxy send X-Forwarded-Host and X-Forwarded-Proto. Otherwise use the web app at its own address, or a bearer token.`,
    );
  }
  return null;
}

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

/** The web app's session cookie (decisions.md D87 (2)): the session's random id, httpOnly. */
export const SESSION_COOKIE = "scaffold_session";

/** Whether the request came over HTTPS: directly, or through a proxy that says so in `X-Forwarded-Proto`. */
export function isHttps(c: Context): boolean {
  const forwarded = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return forwarded ? forwarded === "https" : new URL(c.req.url).protocol === "https:";
}

/** The session id the request's cookie carries, if any. */
export const sessionCookie = (c: Context): string | undefined => getCookie(c, SESSION_COOKIE) || undefined;

/** Set (or renew) the cookie until the session's expiry: httpOnly, `SameSite=Lax`, `Secure` over HTTPS, for the whole site. */
export function setSessionCookie(c: Context, sessionId: string, expiresAt: string) {
  const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  setCookie(c, SESSION_COOKIE, sessionId, { httpOnly: true, sameSite: "Lax", secure: isHttps(c), path: "/", maxAge, expires: new Date(expiresAt) });
}

/** Tell the browser to drop the cookie (signed out, or the session is no longer valid). */
export function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { httpOnly: true, sameSite: "Lax", secure: isHttps(c), path: "/" });
}

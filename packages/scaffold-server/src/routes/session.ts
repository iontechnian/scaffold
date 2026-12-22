import { normalizeActorId, ScaffoldError, signInShape, type SessionDTO } from "@scaffold/platform-core";
import type { Context } from "hono";
import { clientAddress } from "../client-address.js";
import type { App, Env } from "../env.js";
import { clearSessionCookie, sessionCookie, setSessionCookie } from "../session-cookie.js";
import { body } from "./body.js";

/** Sign-in answers are never cached. */
const NO_STORE = { "Cache-Control": "no-store" };

/** Who the request acts as, and how it was authenticated. */
function whoAmI(c: Context<Env>): SessionDTO {
  const svc = c.get("svc");
  const auth = c.get("auth");
  return {
    actor: { id: svc.actor.id, kind: svc.actor.kind, display_name: svc.actor.display_name ?? null },
    role: svc.role,
    via: svc.via,
    method: auth.method,
    expires_at: auth.method === "session" ? auth.expires_at : null,
  };
}

/**
 * Web sign-in (PLAT-16, decisions.md D87 (2)). `POST /api/session` runs before any credential (the
 * auth middleware's `isSignIn`, with the CSRF check) and sets the session cookie, or answers 429 with Retry-After while the username or the client address
 * is throttled after failed attempts (PLAT-25); `DELETE` signs
 * out (the cookie's session, whatever authenticated the request); `GET` says who is signed in, by cookie or token. Over HTTP only, never MCP.
 */
export function registerSessionRoutes(app: App) {
  app.get("/api/session", (c) => c.json(whoAmI(c)));

  app.post("/api/session", async (c) => {
    const input = await body(c, signInShape);
    let session;
    try {
      session = await c.get("svc").services.sessions.signIn(input, { user_agent: c.req.header("user-agent"), ip: clientAddress(c) });
    } catch (err) {
      // A throttled attempt (PLAT-25): 429 with Retry-After, the same for any username.
      if (!(err instanceof ScaffoldError) || err.code !== "RATE_LIMITED") throw err;
      const { retry_after } = err.details as { retry_after: number };
      return c.json(err.toJSON(), 429, { ...NO_STORE, "Retry-After": String(retry_after) });
    }
    if (!session) {
      return c.json(
        { error: "UNAUTHORIZED", message: "Wrong username or password.", hint: "Check both and try again. If you forgot your password, ask an admin to reset it (`scaffold user reset-password`)." },
        401,
        NO_STORE,
      );
    }
    setSessionCookie(c, session.id, session.expires_at);
    const dto: SessionDTO = { actor: { id: session.actor.id, kind: session.actor.kind, display_name: session.actor.display_name ?? null }, role: session.role, via: null, method: "session", expires_at: session.expires_at };
    return c.json(dto, 200, NO_STORE);
  });

  app.delete("/api/session", async (c) => {
    // The cookie's session ends even when a bearer token authenticated the request (a browser may
    // send both), so signing out never leaves it usable.
    const auth = c.get("auth");
    const session = auth.method === "session" ? auth.session : sessionCookie(c);
    const signedOut = session !== undefined ? await c.get("svc").services.sessions.signOut(session) : false;
    clearSessionCookie(c);
    return c.json({ signed_out: signedOut }, 200, NO_STORE);
  });
}

/** Whether a `:id` path parameter names the caller ("me" or their own id). */
export function isCaller(c: Context<Env>, id: string): boolean {
  if (id.trim().toLowerCase() === "me") return true;
  try {
    return normalizeActorId(id) === c.get("svc").actor.id;
  } catch {
    return false;
  }
}

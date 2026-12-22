import { changePasswordShape, createUserShape, resetPasswordShape } from "@scaffold/platform-core";
import type { App } from "../env.js";
import { clearSessionCookie } from "../session-cookie.js";
import { body } from "./body.js";
import { isCaller } from "./session.js";

/** Answers to requests that carried a password are never cached. */
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Users (PLAT-16, decisions.md D87 (4)): admins create, list, disable, enable and reset them (checked
 * in `UserService`); anyone signed in changes their own password (`/api/users/me/password`) and ends
 * their own sessions. Over HTTP and the CLI, never MCP.
 */
export function registerUserRoutes(app: App) {
  app.get("/api/users", async (c) => c.json(await c.get("svc").services.users.listUsers()));
  app.post("/api/users", async (c) => c.json(await c.get("svc").services.users.createUser(await body(c, createUserShape)), 201, NO_STORE));
  // Registered before `/api/users/:id/password`, so "me" is your own password, which needs the current one.
  app.put("/api/users/me/password", async (c) => {
    const auth = c.get("auth");
    const user = await c.get("svc").services.users.changePassword(await body(c, changePasswordShape), auth.method === "session" ? auth.session : undefined);
    return c.json(user, 200, NO_STORE);
  });
  app.put("/api/users/:id/password", async (c) => c.json(await c.get("svc").services.users.resetPassword(c.req.param("id"), await body(c, resetPasswordShape)), 200, NO_STORE));
  app.post("/api/users/:id/disable", async (c) => c.json(await c.get("svc").services.users.disableUser(c.req.param("id"))));
  app.post("/api/users/:id/enable", async (c) => c.json(await c.get("svc").services.users.enableUser(c.req.param("id"))));
  app.delete("/api/users/:id/sessions", async (c) => {
    const ended = await c.get("svc").services.sessions.endSessions(c.req.param("id"));
    // Ending your own sessions ends this one too, so the browser drops its cookie.
    if (isCaller(c, c.req.param("id")) && c.get("auth").method === "session") clearSessionCookie(c);
    return c.json({ ended });
  });
}

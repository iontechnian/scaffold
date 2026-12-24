import { approveCliLoginShape, pollCliLoginShape, ScaffoldError, startCliLoginShape } from "@scaffold/platform-core";
import type { Context } from "hono";
import { clientAddress } from "../client-address.js";
import type { App, Env } from "../env.js";
import { body } from "./body.js";

/** Answers here may carry a token or a device code: never cached. */
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * `scaffold login` through the browser (PLAT-22, decisions.md D97). `start` and `poll` are the CLI's,
 * before it has any credential (the auth middleware's `isCliLoginExchange` runs them on the base
 * handle); the rest are the web app's approval page, for a person signed in as themselves. HTTP
 * only, never MCP (D50 (1)).
 */
export function registerCliLoginRoutes(app: App) {
  app.post("/api/cli-login/start", async (c) =>
    rateLimited(c, async () => c.json(await c.get("svc").services.cliLogins.start(await body(c, startCliLoginShape), { ip: clientAddress(c), user_agent: c.req.header("user-agent") }), 201, NO_STORE)),
  );
  app.post("/api/cli-login/poll", async (c) => c.json(await c.get("svc").services.cliLogins.poll(await body(c, pollCliLoginShape)), 200, NO_STORE));
  app.get("/api/cli-login/requests/:code", async (c) => c.json(await c.get("svc").services.cliLogins.get(c.req.param("code")), 200, NO_STORE));
  app.post("/api/cli-login/requests/:code/approve", async (c) => c.json(await c.get("svc").services.cliLogins.approve(c.req.param("code"), await body(c, approveCliLoginShape)), 200, NO_STORE));
  app.post("/api/cli-login/requests/:code/deny", async (c) => c.json(await c.get("svc").services.cliLogins.deny(c.req.param("code")), 200, NO_STORE));
}

/** RATE_LIMITED as 429 with Retry-After, as signing in answers it. */
async function rateLimited(c: Context<Env>, fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (!(err instanceof ScaffoldError) || err.code !== "RATE_LIMITED") throw err;
    const { retry_after } = err.details as { retry_after: number };
    return c.json(err.toJSON(), 429, { ...NO_STORE, "Retry-After": String(retry_after) });
  }
}

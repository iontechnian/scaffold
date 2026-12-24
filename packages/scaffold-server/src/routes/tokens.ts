import { createAgentTokenShape, createCliTokenShape, issueTokenShape, listAccessTokensShape } from "@scaffold/platform-core";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

/** The response carrying a secret is never cached. */
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Access tokens for the web app's Access tokens screen (TASKER-7, decisions.md D50): humans only,
 * never over MCP. A created token's secret is in the POST response once and never again.
 */
export function registerTokenRoutes(app: App) {
  app.get("/api/tokens", async (c) => c.json(await c.get("svc").services.tokenAccess.listAccessTokens(query(c, listAccessTokensShape))));
  // An agent token that works for the caller, e.g. for their own Claude Code.
  app.post("/api/tokens", async (c) => c.json(await c.get("svc").services.tokenAccess.createAgentToken(await body(c, createAgentTokenShape)), 201, NO_STORE));
  // A human token for the caller themselves, for `scaffold login` (PLAT-26): their role or a lower one.
  app.post("/api/tokens/cli", async (c) => c.json(await c.get("svc").services.tokenAccess.createCliToken(await body(c, createCliTokenShape)), 201, NO_STORE));
  // A token for anyone, admins only (`scaffold token create --issue`).
  app.post("/api/tokens/issue", async (c) => c.json(await c.get("svc").services.tokenAccess.issueToken(await body(c, issueTokenShape)), 201, NO_STORE));
  app.delete("/api/tokens/:id", async (c) => c.json(await c.get("svc").services.tokenAccess.revokeAccessToken(c.req.param("id"))));
}

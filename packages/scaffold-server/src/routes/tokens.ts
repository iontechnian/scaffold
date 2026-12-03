import { createAgentTokenShape, issueTokenShape, listAccessTokensShape } from "@scaffold/platform-core";
import { z } from "zod";
import type { App } from "../env.js";
import { body } from "./body.js";

const listQuery = z.object(listAccessTokensShape);
/** The response carrying a secret is never cached. */
const NO_STORE = { "Cache-Control": "no-store" };
const flag = (v: string | undefined) => (v === undefined || v === "" ? undefined : v === "true" || v === "1");

/**
 * Access tokens for the web app's Access tokens screen (TASKER-7, decisions.md D49): humans only,
 * never over MCP. A created token's secret is in the POST response once and never again.
 */
export function registerTokenRoutes(app: App) {
  app.get("/api/tokens", async (c) => {
    const input = listQuery.parse({ all: flag(c.req.query("all")), revoked: flag(c.req.query("revoked")) });
    return c.json(await c.get("svc").services.tokenAccess.listAccessTokens(input));
  });
  // An agent token that works for the caller, e.g. for their own Claude Code.
  app.post("/api/tokens", async (c) => c.json(await c.get("svc").services.tokenAccess.createAgentToken(await body(c, createAgentTokenShape)), 201, NO_STORE));
  // A token for anyone, admins only (`scaffold-admin token create`).
  app.post("/api/tokens/issue", async (c) => c.json(await c.get("svc").services.tokenAccess.issueToken(await body(c, issueTokenShape)), 201, NO_STORE));
  app.delete("/api/tokens/:id", async (c) => c.json(await c.get("svc").services.tokenAccess.revokeAccessToken(c.req.param("id"))));
}

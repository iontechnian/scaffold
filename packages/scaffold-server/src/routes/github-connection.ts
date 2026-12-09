import { connectGitHubShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/** A response to a request that carried a secret is never cached. */
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The instance's GitHub connection (GH-3, docs/suite/github.md §3, decisions.md D63). Any signed-in
 * caller reads it (members get only `connected` and `login`); connecting and disconnecting are for
 * human admins, checked by the service. Never over MCP, so the token never passes through an agent.
 */
export function registerGitHubConnectionRoutes(app: App) {
  app.get("/api/github/connection", async (c) => c.json(await c.get("svc").services.githubConnection.status()));
  app.put("/api/github/connection", async (c) => c.json(await c.get("svc").services.githubConnection.connect(await body(c, connectGitHubShape)), 200, NO_STORE));
  app.delete("/api/github/connection", async (c) => c.json(await c.get("svc").services.githubConnection.disconnect()));
}

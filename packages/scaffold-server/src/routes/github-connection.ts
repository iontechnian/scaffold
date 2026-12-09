import { connectGitHubShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * The instance's GitHub connection (GH-3, docs/suite/github.md §3, decisions.md D63). Any signed-in
 * caller reads it (members get only `connected` and `login`); connecting and disconnecting are for
 * human admins, checked by the service. Never over MCP, so the token never passes through an agent.
 */
export function registerGitHubConnectionRoutes(app: App) {
  // A request that carried the token is never cached, refusals included: set here after the error handler
  // has built them, and by the auth middleware (auth.ts) on its 401, since this one doesn't run then.
  app.use("/api/github/connection", async (c, next) => {
    await next();
    if (c.req.method === "PUT") c.res.headers.set("Cache-Control", "no-store");
  });
  app.get("/api/github/connection", async (c) => c.json(await c.get("svc").services.githubConnection.status()));
  app.put("/api/github/connection", async (c) => c.json(await c.get("svc").services.githubConnection.connect(await body(c, connectGitHubShape))));
  app.delete("/api/github/connection", async (c) => c.json(await c.get("svc").services.githubConnection.disconnect()));
}

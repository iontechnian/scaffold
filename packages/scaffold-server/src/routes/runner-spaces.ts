import type { App } from "../env.js";

/**
 * A runner's spaces (RUN-3, docs/suite/runner.md §4): admin-only, checked by the service; HTTP and
 * the CLI, not MCP (D74 (2)). Both answer the runner. `:space` is the space's key or id.
 */
export function registerRunnerSpaceRoutes(app: App) {
  app.put("/api/runners/:runner/spaces/:space", async (c) => c.json(await c.get("svc").services.runnerSpaces.assign(c.req.param("runner"), c.req.param("space"))));
  app.delete("/api/runners/:runner/spaces/:space", async (c) => c.json(await c.get("svc").services.runnerSpaces.unassign(c.req.param("runner"), c.req.param("space"))));
}

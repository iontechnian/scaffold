import { registerRunnerShape } from "@scaffold/runner-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Runners (RUN-3, docs/suite/runner.md §7, decisions.md D74): a runner registers and sends
 * heartbeats with its agent token; anyone signed in lists and reads them. `:runner` is its name or id.
 */
export function registerRunnerRoutes(app: App) {
  app.get("/api/runners", async (c) => c.json(await c.get("svc").services.runners.list()));
  app.post("/api/runners", async (c) => c.json(await c.get("svc").services.runners.register(await body(c, registerRunnerShape))));
  app.get("/api/runners/:runner", async (c) => c.json(await c.get("svc").services.runners.get(c.req.param("runner"))));
  app.post("/api/runners/:runner/heartbeat", async (c) => c.json(await c.get("svc").services.runners.heartbeat(c.req.param("runner"))));
}

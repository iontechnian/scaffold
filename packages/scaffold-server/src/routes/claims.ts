import { claimTaskShape, releaseTaskShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Claiming and releasing a task over HTTP, as MCP's claim_task and release_task do: for the runner
 * (RUN-5), which takes released tasks with a lease and hands them back (docs/suite/runner.md §4).
 * Both answer in compact form.
 */
export function registerClaimRoutes(app: App) {
  app.post("/api/tasks/:ref/claim", async (c) =>
    c.json(await c.get("svc").services.claims.claimTask({ ...(await body(c, claimTaskShape, { task: c.req.param("ref") })), detail: "compact" })),
  );
  app.post("/api/tasks/:ref/release", async (c) =>
    c.json(await c.get("svc").services.claims.releaseTask({ ...(await body(c, releaseTaskShape, { task: c.req.param("ref") })), detail: "compact" })),
  );
}

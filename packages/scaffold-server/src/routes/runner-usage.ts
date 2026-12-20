import type { App } from "../env.js";

/**
 * Usage against budgets (RUN-12, docs/suite/runner.md §7, decisions.md D85): every runner's spend
 * over the last 5 hours and 7 days, its budgets and its open runs' spend, and the total. Anyone
 * signed in reads it.
 */
export function registerRunnerUsageRoutes(app: App) {
  app.get("/api/runner-usage", async (c) => c.json(await c.get("svc").services.usage.summary()));
}

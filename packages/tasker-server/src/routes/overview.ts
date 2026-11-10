import type { App } from "../env.js";

export function registerOverviewRoutes(app: App) {
  app.get("/api/overview", async (c) => c.json(await c.get("svc").services.overview.getOverview()));
}

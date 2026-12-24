import { prBackfillShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * The backfill from `metadata.pr` (GH-9, docs/suite/github.md §7 and §9), for `scaffold github
 * backfill` (PLAT-20): admin-only in the service. Tasker's services are the request's own. It
 * doesn't run the PR automation, since its links start handled.
 */
export function registerGitHubBackfillRoutes(app: App) {
  app.post("/api/github/backfill", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.prBackfill.run(svc.services, await body(c, prBackfillShape)));
  });
}

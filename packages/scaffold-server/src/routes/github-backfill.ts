import { prBackfillShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { syncPasses } from "../github-sync-passes.js";
import { body } from "./body.js";

/**
 * The backfill from `metadata.pr` (GH-9, docs/suite/github.md §7 and §9), for `scaffold github
 * backfill` (PLAT-20): admin-only in the service. Tasker's services are the request's own. It
 * doesn't run the PR automation, since its links start handled. Tracked by `syncPasses` like sync
 * now, so shutdown stops it before its next task (the report says `stopped`) and waits for it
 * before the database closes.
 */
export function registerGitHubBackfillRoutes(app: App) {
  app.post("/api/github/backfill", async (c) => {
    const svc = c.get("svc");
    const input = await body(c, prBackfillShape);
    return c.json(await syncPasses.run((signal) => svc.services.prBackfill.run(svc.services, input, { signal })));
  });
}

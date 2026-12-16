import { settlePrAutomation, syncNowShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { syncPasses } from "../github-sync-passes.js";
import { body } from "./body.js";

/**
 * Sync now (GH-7, docs/suite/github.md §6, decisions.md D66): the poller's pass at once, for every
 * live repo or one space's (`{ space }`), under the same leases. Any signed-in caller may press it;
 * a repo synced in the last 30 seconds is skipped and reported `fresh`. The PR automation runs
 * after it, with this request's handle (GH-8, github.md §7).
 */
export function registerGitHubSyncRoutes(app: App) {
  app.post("/api/github/sync", async (c) => {
    const input = await body(c, syncNowShape);
    // Tracked, so shutdown stops the pass and waits for it to release its lease (github-sync-passes.ts).
    // Tracked with the PR automation after it, so shutdown waits for both (github-sync-passes.ts).
    const report = await syncPasses.run(async (signal) => {
      const r = await c.get("svc").services.pullRequestSync.syncNow(input, { signal });
      await settlePrAutomation(c.get("svc"));
      return r;
    });
    return c.json(report);
  });
}

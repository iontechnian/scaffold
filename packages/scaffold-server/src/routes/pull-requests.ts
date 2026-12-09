import { linkPullRequestShape, settlePrAutomation, unlinkPullRequestShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { syncPasses } from "../github-sync-passes.js";
import { body } from "./body.js";
import { query } from "./query.js";

/**
 * A task's pull requests (GH-12, docs/suite/github.md §5 and §10): the task drawer links one by hand
 * (`{ pull_request }`: a number in the space's repo, `owner/repo#42`, a URL or a `github-pr://` link)
 * and unlinks one (`?pull_request=...`). Reading them is get_task's `pull_requests`. `:ref` is the
 * task's ref or id. Permissions and checks are the service's. Each runs the PR automation after it
 * with this request's handle, so `via` is the caller (github.md §7), tracked by `syncPasses` so
 * shutdown waits for it.
 */
export function registerPullRequestRoutes(app: App) {
  app.post("/api/tasks/:ref/pull-requests", async (c) => {
    const linked = await c.get("svc").services.pullRequests.link(await body(c, linkPullRequestShape, { task: c.req.param("ref") }));
    await syncPasses.run(() => settlePrAutomation(c.get("svc")));
    return c.json(linked, 201);
  });
  app.delete("/api/tasks/:ref/pull-requests", async (c) => {
    const unlinked = await c.get("svc").services.pullRequests.unlink(query(c, unlinkPullRequestShape, { task: c.req.param("ref") }));
    await syncPasses.run(() => settlePrAutomation(c.get("svc")));
    return c.json(unlinked);
  });
}

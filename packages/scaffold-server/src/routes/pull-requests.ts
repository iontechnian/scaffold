import { linkPullRequestShape, unlinkPullRequestShape } from "@scaffold/github-core";
import { z } from "zod";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * A task's pull requests (GH-12, docs/suite/github.md §5 and §10): the task drawer links one by hand
 * (`{ pull_request }`: a number in the space's repo, `owner/repo#42`, a URL or a `github-pr://` link)
 * and unlinks one (`?pull_request=...`). Reading them is get_task's `pull_requests`. `:ref` is the
 * task's ref or id. Permissions and checks are the service's.
 */
export function registerPullRequestRoutes(app: App) {
  app.post("/api/tasks/:ref/pull-requests", async (c) => c.json(await c.get("svc").services.pullRequests.link(await body(c, linkPullRequestShape, { task: c.req.param("ref") })), 201));
  app.delete("/api/tasks/:ref/pull-requests", async (c) => c.json(await c.get("svc").services.pullRequests.unlink(z.object(unlinkPullRequestShape).parse({ ...c.req.query(), task: c.req.param("ref") }))));
}

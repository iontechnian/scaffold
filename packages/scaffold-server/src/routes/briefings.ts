import { getBriefingShape } from "@scaffold/runner-core";
import { z } from "zod";
import type { App } from "../env.js";

const getBriefingQuery = z.object(getBriefingShape);

/**
 * A build agent's briefing (RUN-8, docs/suite/runner.md §5): the task, what it names, the files
 * earlier related tasks touched and the open PRs touching them, with `markdown` for the runner to put
 * in the agent's prompt. Read through the request's own Tasker services; for anyone signed in.
 */
export function registerBriefingRoutes(app: App) {
  app.get("/api/briefings/:task", async (c) => {
    const comments = c.req.query("comments");
    const input = getBriefingQuery.parse({ task: c.req.param("task"), comments: comments ? Number(comments) : undefined });
    const svc = c.get("svc");
    return c.json(await svc.services.briefings.get(svc.services, input));
  });
}

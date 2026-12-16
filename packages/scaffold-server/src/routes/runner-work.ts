import { listWorkShape } from "@scaffold/runner-core";
import { z } from "zod";
import type { App } from "../env.js";

const listWorkQuery = z.object(listWorkShape);

/**
 * A runner's released work (RUN-3, decisions.md D73): the ready `todo` tasks of its non-archived
 * spaces, read through the request's own Tasker services, with each space's `runner_merges_prs`.
 */
export function registerRunnerWorkRoutes(app: App) {
  app.get("/api/runners/:runner/work", async (c) => {
    const limit = c.req.query("limit");
    const input = listWorkQuery.parse({ limit: limit ? Number(limit) : undefined });
    const svc = c.get("svc");
    return c.json(await svc.services.releasedWork.list(svc.services, c.req.param("runner"), input));
  });
}

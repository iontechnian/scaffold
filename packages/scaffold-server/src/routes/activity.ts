import { getActivityShape } from "@scaffold/tasker-core";
import { z } from "zod";
import type { App } from "../env.js";

const getActivityQuery = z.object(getActivityShape);

export function registerActivityRoutes(app: App) {
  app.get("/api/activity", async (c) => {
    const q = c.req.query();
    // Validated against the same shape as the get_activity tool, so a bad `subject` or `limit` is a 400.
    const input = getActivityQuery.parse({
      task: q.task || undefined,
      space: q.space || undefined,
      actor: q.actor || undefined,
      subject: q.subject || undefined,
      since: q.since || undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    });
    return c.json(await c.get("svc").services.activity.getActivity(input));
  });
}

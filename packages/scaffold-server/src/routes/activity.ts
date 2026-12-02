import type { App } from "../env.js";

export function registerActivityRoutes(app: App) {
  app.get("/api/activity", async (c) => {
    const q = c.req.query();
    return c.json(
      await c.get("svc").services.activity.getActivity({
        task: q.task || undefined,
        space: q.space || undefined,
        actor: q.actor || undefined,
        subject: q.subject || undefined,
        since: q.since || undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    );
  });
}

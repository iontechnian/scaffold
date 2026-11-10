import { editChecklistShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Checklists (TASKER-13): one endpoint for every checklist operation (add/check/uncheck/remove/rename/move).
export function registerChecklistRoutes(app: App) {
  app.get("/api/tasks/:ref/checklist", async (c) => c.json((await c.get("svc").services.tasks.getTask({ task: c.req.param("ref"), comment_limit: 0, activity_limit: 0 })).checklist));
  app.post("/api/tasks/:ref/checklist", async (c) =>
    c.json(await c.get("svc").services.checklists.editChecklist(await body(c, editChecklistShape, { task: c.req.param("ref") }))),
  );
}

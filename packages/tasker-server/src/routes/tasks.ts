import { createTasksShape, queryTasksShape, updateTaskShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerTaskRoutes(app: App) {
  app.post("/api/tasks/query", async (c) => c.json(await c.get("svc").queryTasks(await body(c, queryTasksShape))));
  app.post("/api/tasks", async (c) => c.json(await c.get("svc").createTasks(await body(c, createTasksShape)), 201));
  app.get("/api/tasks/:ref", async (c) => c.json(await c.get("svc").getTask({ task: c.req.param("ref"), comment_limit: 200, activity_limit: 100 })));
  app.patch("/api/tasks/:ref", async (c) => c.json(await c.get("svc").updateTask(await body(c, updateTaskShape, { task: c.req.param("ref") }))));
}

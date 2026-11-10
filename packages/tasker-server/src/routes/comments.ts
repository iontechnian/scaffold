import { addCommentShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerCommentRoutes(app: App) {
  app.post("/api/tasks/:ref/comments", async (c) => c.json(await c.get("svc").services.comments.addComment(await body(c, addCommentShape, { task: c.req.param("ref") })), 201));
}

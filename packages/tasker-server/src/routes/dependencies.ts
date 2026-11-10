import { setDependencyShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

export function registerDependencyRoutes(app: App) {
  app.post("/api/tasks/:ref/dependencies", async (c) =>
    c.json(await c.get("svc").services.dependencies.setDependency(await body(c, setDependencyShape, { task: c.req.param("ref") }))),
  );
}

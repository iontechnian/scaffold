import { applySandboxShape, createSandboxShape, updateSandboxShape } from "@scaffold/runner-core";
import type { App } from "../env.js";
import { body, strictBody } from "./body.js";

/**
 * Sandbox definitions (RUN-9, docs/suite/runner.md §2, decisions.md D83): anyone signed in lists and
 * reads them (a runner reads its settings with its own token); admins create and edit them (checked
 * by the service). `:sandbox` is its name or id; `PUT` is the upsert of a whole definition (D90), named
 * by the path, and `PATCH` a small edit. Spaces are read through the request's own Tasker services.
 */
export function registerSandboxRoutes(app: App) {
  app.get("/api/sandboxes", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.sandboxes.list(svc.services));
  });
  app.post("/api/sandboxes", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.sandboxes.create(svc.services, await body(c, createSandboxShape)));
  });
  app.get("/api/sandboxes/:sandbox", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.sandboxes.get(svc.services, c.req.param("sandbox")));
  });
  app.put("/api/sandboxes/:sandbox", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.sandboxes.apply(svc.services, await strictBody(c, applySandboxShape), c.req.param("sandbox")));
  });
  app.patch("/api/sandboxes/:sandbox", async (c) => {
    const svc = c.get("svc");
    return c.json(await svc.services.sandboxes.update(svc.services, c.req.param("sandbox"), await body(c, updateSandboxShape)));
  });
}

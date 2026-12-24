import { getPlaybookShape, getPlaybooksShape, playbookHistoryShape, resetPlaybookShape, setPlaybookShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

// Playbooks (TASKER-22), for Space settings' Process section and `scaffold playbook` (PLAT-20).
// Reading is open; PUT and DELETE are admin-only (the service answers a member with FORBIDDEN, 403).
// `?space=KEY` picks the level; without it, the instance-wide one. `/api/playbook-overrides` lists
// the built-in names and every override, at every level.
export function registerPlaybookRoutes(app: App) {
  app.get("/api/playbooks", async (c) => c.json(await c.get("svc").services.playbooks.getPlaybooks(query(c, getPlaybooksShape).space)));
  app.get("/api/playbook-overrides", async (c) => c.json(await c.get("svc").services.playbooks.listPlaybooks()));
  app.get("/api/playbooks/:name", async (c) => {
    const input = query(c, getPlaybookShape, { name: c.req.param("name") });
    return c.json(await c.get("svc").services.playbooks.getPlaybook(input.name, input.space));
  });
  app.get("/api/playbooks/:name/history", async (c) => c.json(await c.get("svc").services.playbooks.playbookHistory(query(c, playbookHistoryShape, { name: c.req.param("name") }))));
  app.put("/api/playbooks/:name", async (c) => c.json(await c.get("svc").services.playbooks.setPlaybook(await body(c, setPlaybookShape, { name: c.req.param("name") }))));
  app.delete("/api/playbooks/:name", async (c) => c.json(await c.get("svc").services.playbooks.resetPlaybook(query(c, resetPlaybookShape, { name: c.req.param("name") }))));
}

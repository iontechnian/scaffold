import { setCustomPromptShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Custom MCP prompts (TASKER-21), for `scaffold prompt` (PLAT-20). Reading is open; PUT and DELETE
// are admin-only (the service answers a member with FORBIDDEN, 403). `:name` is the prompt's name.
export function registerCustomPromptRoutes(app: App) {
  app.get("/api/prompts", async (c) => c.json(await c.get("svc").services.customPrompts.listPrompts()));
  app.get("/api/prompts/:name", async (c) => c.json(await c.get("svc").services.customPrompts.getPrompt(c.req.param("name"))));
  app.put("/api/prompts/:name", async (c) => c.json(await c.get("svc").services.customPrompts.setPrompt(await body(c, setCustomPromptShape, { name: c.req.param("name") }))));
  app.delete("/api/prompts/:name", async (c) => c.json(await c.get("svc").services.customPrompts.deletePrompt(c.req.param("name"))));
}

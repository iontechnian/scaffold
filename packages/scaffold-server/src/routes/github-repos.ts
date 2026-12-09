import { setSpaceRepoShape } from "@scaffold/github-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * A space's GitHub repository (GH-4, docs/suite/github.md §4, decisions.md D64). Any signed-in caller
 * reads it; setting and clearing are admin-only, checked by the service. `:space` is the space's key or id.
 */
export function registerGitHubRepoRoutes(app: App) {
  app.get("/api/spaces/:space/github", async (c) => c.json(await c.get("svc").services.spaceRepos.get(c.req.param("space"))));
  app.put("/api/spaces/:space/github", async (c) => c.json(await c.get("svc").services.spaceRepos.set(c.req.param("space"), await body(c, setSpaceRepoShape))));
  app.delete("/api/spaces/:space/github", async (c) => c.json(await c.get("svc").services.spaceRepos.clear(c.req.param("space"))));
}

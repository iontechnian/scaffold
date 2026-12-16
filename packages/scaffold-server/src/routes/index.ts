import type { App } from "../env.js";
import { registerDiagramRoutes } from "./diagram.js";
import { registerDocsRoutes } from "./docs.js";
import { registerGitHubRoutes } from "./github.js";
import { registerPlatformRoutes } from "./platform.js";
import { registerRunnerModuleRoutes } from "./runner.js";
import { registerTaskerRoutes } from "./tasker.js";

/**
 * Every /api route group, one line per module (plus the platform's own). Each group lists its
 * entities' route files; the modules themselves are composed in `../modules.ts`.
 */
export function registerApiRoutes(app: App) {
  registerPlatformRoutes(app);
  registerTaskerRoutes(app);
  registerDocsRoutes(app);
  registerDiagramRoutes(app);
  registerGitHubRoutes(app);
  registerRunnerModuleRoutes(app);
}

import type { App } from "../env.js";
import { registerRunnerQuestionRoutes } from "./runner-questions.js";
import { registerBriefingRoutes } from "./briefings.js";
import { registerRunnerSpaceRoutes } from "./runner-spaces.js";
import { registerRunnerWorkRoutes } from "./runner-work.js";
import { registerRunnerRoutes } from "./runners.js";
import { registerRunnerUsageRoutes } from "./runner-usage.js";
import { registerRunRoutes } from "./runs.js";
import { registerSandboxRoutes } from "./sandboxes.js";

/** The runner module's /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerRunnerModuleRoutes(app: App) {
  registerRunnerRoutes(app);
  registerRunnerSpaceRoutes(app);
  registerRunnerWorkRoutes(app);
  registerRunRoutes(app);
  registerRunnerQuestionRoutes(app);
  registerBriefingRoutes(app);
  registerSandboxRoutes(app);
  registerRunnerUsageRoutes(app);
}

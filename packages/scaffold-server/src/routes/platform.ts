import type { App } from "../env.js";
import { registerActivityRoutes } from "./activity.js";

/** The platform's /api routes (platform-core's services, shared by every module), one line per entity. */
export function registerPlatformRoutes(app: App) {
  registerActivityRoutes(app);
}

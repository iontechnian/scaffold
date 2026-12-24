import type { App } from "../env.js";
import { registerActivityRoutes } from "./activity.js";
import { registerCliLoginRoutes } from "./cli-logins.js";
import { registerLinkRoutes } from "./links.js";
import { registerSessionRoutes } from "./session.js";
import { registerTokenRoutes } from "./tokens.js";
import { registerUserRoutes } from "./users.js";

/** The platform's /api routes (platform-core's services, shared by every module), one line per entity. */
export function registerPlatformRoutes(app: App) {
  registerActivityRoutes(app);
  registerLinkRoutes(app);
  registerTokenRoutes(app);
  registerSessionRoutes(app);
  registerUserRoutes(app);
  registerCliLoginRoutes(app);
}

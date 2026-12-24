import type { App } from "../env.js";
import { registerChecklistRoutes } from "./checklists.js";
import { registerClaimRoutes } from "./claims.js";
import { registerCommentRoutes } from "./comments.js";
import { registerCustomFieldRoutes } from "./custom-fields.js";
import { registerCustomPromptRoutes } from "./custom-prompts.js";
import { registerDependencyRoutes } from "./dependencies.js";
import { registerEvidenceRoutes } from "./evidence.js";
import { registerFolderRoutes } from "./folders.js";
import { registerListRoutes } from "./lists.js";
import { registerOverviewRoutes } from "./overview.js";
import { registerPlaybookRoutes } from "./playbooks.js";
import { registerProcessSettingRoutes } from "./process-settings.js";
import { registerSpaceRoutes } from "./spaces.js";
import { registerStatusRoutes } from "./statuses.js";
import { registerTaskRoutes } from "./tasks.js";
import { registerViewRoutes } from "./views.js";

/** Tasker's /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerTaskerRoutes(app: App) {
  registerOverviewRoutes(app);
  registerSpaceRoutes(app);
  registerStatusRoutes(app);
  registerListRoutes(app);
  registerFolderRoutes(app);
  registerTaskRoutes(app);
  registerClaimRoutes(app);
  registerCommentRoutes(app);
  registerDependencyRoutes(app);
  registerChecklistRoutes(app);
  registerCustomFieldRoutes(app);
  registerViewRoutes(app);
  registerEvidenceRoutes(app);
  registerProcessSettingRoutes(app);
  registerPlaybookRoutes(app);
  registerCustomPromptRoutes(app);
}

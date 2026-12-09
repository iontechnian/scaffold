import type { App } from "../env.js";
import { registerGitHubConnectionRoutes } from "./github-connection.js";
import { registerGitHubRepoRoutes } from "./github-repos.js";
import { registerGitHubSyncRoutes } from "./github-sync.js";

/** GitHub's /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerGitHubRoutes(app: App) {
  registerGitHubConnectionRoutes(app);
  registerGitHubRepoRoutes(app);
  registerGitHubSyncRoutes(app);
}

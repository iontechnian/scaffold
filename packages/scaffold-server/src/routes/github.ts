import type { App } from "../env.js";
import { registerGitHubBackfillRoutes } from "./github-backfill.js";
import { registerGitHubConnectionRoutes } from "./github-connection.js";
import { registerGitHubRepoRoutes } from "./github-repos.js";
import { registerGitHubSyncRoutes } from "./github-sync.js";
import { registerPullRequestRoutes } from "./pull-requests.js";

/** GitHub's /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerGitHubRoutes(app: App) {
  registerGitHubConnectionRoutes(app);
  registerGitHubRepoRoutes(app);
  registerPullRequestRoutes(app);
  registerGitHubSyncRoutes(app);
  registerGitHubBackfillRoutes(app);
}

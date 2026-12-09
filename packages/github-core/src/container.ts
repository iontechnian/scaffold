import { ActivityLogger, type ActorScope, type PlatformServices, type Root as PlatformRoot } from "@scaffold/platform-core";
import { ConnectionRepository } from "./entities/connection/connection.repository.js";
import { ConnectionService } from "./entities/connection/connection.service.js";
import { GitHubClients } from "./entities/connection/github-clients.js";
import { SpaceRepoRepository } from "./entities/space-repo/space-repo.repository.js";
import { SpaceRepoService } from "./entities/space-repo/space-repo.service.js";
import type { GitHubDB } from "./db/schema.js";
import type { GitHubRoot } from "./github-root.js";
import type { GitHubNeeds } from "./needs.js";

/** The root scope (platform-core's `Root`) seen through GitHub's tables. */
export type Root = PlatformRoot<GitHubDB>;

/**
 * GitHub's composition root, like Docs' `container.ts`: wires every GitHub repository and service
 * for one actor scope with plain constructor injection. Runs once per scope (per HTTP request), so
 * it only allocates small objects. `platform` holds the platform's services, including the link
 * registry, through which GitHub reaches Tasker's tasks and spaces (`task://`, `space://`) without
 * importing tasker-core (decisions.md D62).
 *
 * The connection is GH-3's and space repos GH-4's; pull requests (GH-5), sync (GH-7) and the automation
 * (GH-8) construct theirs below, taking the API client from `GitHubClients`
 * (`entities/connection/github-clients.ts`, the one place the token is decrypted).
 */
export function createGitHubServices(root: GitHubRoot, scope: ActorScope, platform: PlatformServices, _needs: GitHubNeeds = {}) {
  const { db, clock, ids } = root;
  const activity = new ActivityLogger(scope, clock, ids, platform.links);
  const connectionRows = new ConnectionRepository();
  const clients = new GitHubClients(connectionRows, root.api, root.secretKey, clock);
  return {
    githubConnection: new ConnectionService(db, scope, connectionRows, root.api, root.secretKey, activity, clock),
    spaceRepos: new SpaceRepoService(db, scope, new SpaceRepoRepository(), clients, platform.links, activity, clock),
  };
}

/** GitHub's own services, as its module contributes them. */
export type GitHubServices = ReturnType<typeof createGitHubServices>;
/** `svc.services` as GitHub's adapters see it: the platform's services plus GitHub's. */
export type Services = PlatformServices & GitHubServices;

import type { ActorScope, PlatformServices, Root as PlatformRoot } from "@scaffold/platform-core";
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
 * No services yet: the connection (GH-3), space repos (GH-4), pull requests (GH-5), sync (GH-7)
 * and the automation (GH-8) each construct theirs below and add them to the returned object.
 */
export function createGitHubServices(_root: GitHubRoot, _scope: ActorScope, _platform: PlatformServices, _needs: GitHubNeeds = {}) {
  return {};
}

/** GitHub's own services, as its module contributes them. */
export type GitHubServices = ReturnType<typeof createGitHubServices>;
/** `svc.services` as GitHub's adapters see it: the platform's services plus GitHub's. */
export type Services = PlatformServices & GitHubServices;

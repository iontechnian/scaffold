import type { ScaffoldModule } from "@scaffold/platform-core";
import { FetchGitHubApi } from "./api/fetch-github-api.js";
import type { GitHubApiFactory } from "./api/github-api.port.js";
import { createGitHubServices, type GitHubServices } from "./container.js";
import { migrations } from "./db/migrations/index.js";
import { GITHUB_PERSONA } from "./entities/automation/github-persona.js";
import { PullRequestLinkResolver } from "./entities/pull-request/pull-request.links.js";
import { githubRoots } from "./github-root.js";
import type { GitHubNeeds } from "./needs.js";

export interface GitHubModuleOptions {
  /** How the module builds its API client for a token. By default `FetchGitHubApi` against api.github.com; tests pass the fake's. */
  api?: GitHubApiFactory;
}

/** The real client: plain `fetch` against api.github.com (github.md §8). */
const fetchApi: GitHubApiFactory = (token) => new FetchGitHubApi({ token });

/**
 * A GitHub module with its own API factory. The server loads `githubModule`; tests build one with
 * the in-memory fake (`test/fake-github.ts`), so they never reach the network (decisions.md D68).
 * The factory isn't a need: needs come from other modules (D5), the API client is GitHub's own.
 */
export function createGitHubModule(options: GitHubModuleOptions = {}): ScaffoldModule<GitHubServices, GitHubNeeds> {
  const githubRoot = githubRoots(options.api ?? fetchApi);
  return {
    name: "github",
    migrations,
    links: [new PullRequestLinkResolver()],
    // The PR automation's persona (D67): shared, so nobody owns it and every caller's run may act as it.
    sharedPersonas: [GITHUB_PERSONA.id],
    createServices: (root, scope, needs, platform) => createGitHubServices(githubRoot(root), scope, platform, needs),
  };
}

/**
 * GitHub as a scaffold module (docs/suite/github.md, decisions.md D62): its migrations
 * (`github/...`, run after every earlier module's) and its composition root. Always loaded by the
 * server; without a connection it does nothing. It reaches Tasker through the link registry, its
 * needs (`GitHubNeeds`) and, for status moves, Tasker's services at call time, never by importing
 * tasker-core. Its `github-pr://` resolver (GH-5) is on `links`, and the `github` persona the PR automation acts as (GH-8) on `sharedPersonas`.
 */
export const githubModule = createGitHubModule();

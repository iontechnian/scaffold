import type { Root as PlatformRoot } from "@scaffold/platform-core";
import type { GitHubApiFactory } from "./api/github-api.port.js";
import type { GitHubDB } from "./db/schema.js";

/** The root scope as GitHub sees it: the platform's, plus what GitHub shares across every scope. */
export interface GitHubRoot extends PlatformRoot<GitHubDB> {
  /** Builds the API client for a token (github.md §8). The connection (GH-3) calls it with the decrypted token. */
  api: GitHubApiFactory;
  // GH-3 adds the secret box here.
}

/**
 * GitHub's root dependencies, created on the first scope of an opened database and reused by every
 * later one (`Scaffold.open` passes the same `root` to each scope's `createServices`), like Docs'
 * `docsRoot`. Each module instance keeps its own map, so a test's module with a fake API factory
 * never shares a root with the real one. Construction does no I/O.
 */
export function githubRoots(api: GitHubApiFactory): (root: PlatformRoot<any>) => GitHubRoot {
  const roots = new WeakMap<PlatformRoot<any>, GitHubRoot>();
  return (root) => {
    let github = roots.get(root);
    if (!github) {
      github = { ...(root as PlatformRoot<GitHubDB>), api };
      roots.set(root, github);
    }
    return github;
  };
}

import type { Root as PlatformRoot } from "@scaffold/platform-core";
import type { GitHubApiFactory } from "./api/github-api.port.js";
import type { GitHubDB } from "./db/schema.js";
import { readSecretKey, type SecretKeyState } from "./entities/connection/secret-key-state.js";

/** The root scope as GitHub sees it: the platform's, plus what GitHub shares across every scope. */
export interface GitHubRoot extends PlatformRoot<GitHubDB> {
  /** Builds the API client for a token (github.md §8). Only `GitHubClients` calls it with the decrypted token. */
  api: GitHubApiFactory;
  /**
   * The secret key the connection's token is sealed under (`SCAFFOLD_SECRET_KEY`, decisions.md D63),
   * read at each use, so setting or changing it needs no new root.
   */
  secretKey: () => SecretKeyState;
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
      github = { ...(root as PlatformRoot<GitHubDB>), api, secretKey: () => readSecretKey() };
      roots.set(root, github);
    }
    return github;
  };
}

import type { ClearedSpaceRepoDTO, SpaceRepoDTO } from "@scaffold/github-core";
import { req } from "./client";
import { githubApi } from "./github";

export type { ClearedSpaceRepoDTO, SpaceRepoDTO };

const path = (space: string) => `/api/spaces/${encodeURIComponent(space)}/github`;

/**
 * A space's GitHub repository (GH-4, GH-11, docs/suite/github.md §4, decisions.md D64). Anyone signed in
 * reads it; setting (checked with GitHub through the instance's connection) and clearing are admin-only.
 */
export const spaceRepoApi = {
  spaceRepo: (space: string) => req<SpaceRepoDTO>("GET", path(space)),
  setSpaceRepo: (space: string, repo: string) => req<SpaceRepoDTO>("PUT", path(space), { repo }),
  clearSpaceRepo: (space: string) => req<ClearedSpaceRepoDTO>("DELETE", path(space)),
};

/** What Space settings' GitHub section calls, so stories can pass a stub (`components/github/SpaceRepoSection`). */
export type SpaceRepoClient = typeof spaceRepoApi & Pick<typeof githubApi, "githubConnection">;

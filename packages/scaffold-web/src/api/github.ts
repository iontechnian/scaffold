import { req } from "./client";
import type { GitHubConnectionDTO, GitHubConnectionSummaryDTO } from "./types";

/**
 * The instance's GitHub connection (GH-3, GH-10, docs/suite/github.md §3, decisions.md D63). An admin
 * reads the whole DTO, a member only `connected` and `login`; connecting and disconnecting are for human
 * admins. The token goes in one PUT and never comes back: answers carry its last four characters only.
 */
export const githubApi = {
  githubConnection: () => req<GitHubConnectionDTO | GitHubConnectionSummaryDTO>("GET", "/api/github/connection"),
  connectGitHub: (token: string) => req<GitHubConnectionDTO>("PUT", "/api/github/connection", { token }),
  disconnectGitHub: () => req<GitHubConnectionDTO>("DELETE", "/api/github/connection"),
};

/** What the connection screen calls, so stories can pass a stub (`components/github/GitHubPage`). */
export type GitHubConnectionClient = typeof githubApi;

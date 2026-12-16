/**
 * GitHub's database type: every GitHub table, one line each, on top of the platform's (`PlatformDB`).
 * Table interfaces live with their entity. Dialect-neutral like Tasker's: text and integer columns,
 * ISO-8601 timestamps as text. The connection (GH-3), space repos (GH-4) and pull requests with their
 * links to tasks (GH-5) and the sync state per repo (GH-7) are here.
 */
import type { PlatformDB } from "@scaffold/platform-core";
import type { GitHubConnectionTable } from "../entities/connection/connection.table.js";
import type { GitHubSpaceReposTable } from "../entities/space-repo/space-repo.table.js";
import type { GitHubPullRequestsTable } from "../entities/pull-request/pull-request.table.js";
import type { GitHubTaskPullRequestsTable } from "../entities/pull-request/task-pull-request.table.js";
import type { GitHubRepoSyncTable } from "../entities/sync/repo-sync.table.js";

export interface GitHubDB extends PlatformDB {
  github_connection: GitHubConnectionTable;
  github_space_repos: GitHubSpaceReposTable;
  github_pull_requests: GitHubPullRequestsTable;
  github_task_pull_requests: GitHubTaskPullRequestsTable;
  github_repo_sync: GitHubRepoSyncTable;
}

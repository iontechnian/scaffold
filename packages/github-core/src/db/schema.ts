/**
 * GitHub's database type: every GitHub table, one line each, on top of the platform's (`PlatformDB`).
 * Table interfaces live with their entity. Dialect-neutral like Tasker's: text and integer columns,
 * ISO-8601 timestamps as text. The connection (GH-3) is here; space repos (GH-4), pull requests
 * and their links (GH-5) and the sync state (GH-7) add theirs.
 */
import type { PlatformDB } from "@scaffold/platform-core";
import type { GitHubConnectionTable } from "../entities/connection/connection.table.js";

export interface GitHubDB extends PlatformDB {
  github_connection: GitHubConnectionTable;
}

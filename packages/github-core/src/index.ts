/**
 * @scaffold/github-core: GitHub as a scaffold module (docs/suite/github.md). One export line per
 * unit; table interfaces stay internal.
 */
export { createGitHubModule, githubModule, type GitHubModuleOptions } from "./module.js";
export type { GitHubNeeds } from "./needs.js";
export type { SubjectActivityColumns, SubjectActivityPort } from "./subject-activity.port.js";
export { createGitHubServices, type GitHubServices, type Services } from "./container.js";
export { migrations as githubMigrations } from "./db/migrations/index.js";
export { githubRoots, type GitHubRoot } from "./github-root.js";
export * from "./api/index.js";
export * from "./entities/connection/index.js";
export * from "./entities/space-repo/index.js";
export * from "./entities/pull-request/index.js";
export * from "./entities/automation/index.js";
export * from "./entities/sync/index.js";
export * from "./entities/backfill/index.js";

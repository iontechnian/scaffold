import type { Services as GitHubServices } from "@scaffold/github-core";
import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";

// run(), serialize and the annotation presets live in platform-mcp; tool modules import them from
// here, so each imports one place (GH-6 re-exports what its tools use).

/**
 * The services GitHub's tools use: the platform's and GitHub's. GH-6's `link_pull_request` and
 * `unlink_pull_request` add Tasker's (task refs), as Diagram's context adds Docs'.
 */
export type Services = GitHubServices;

/** What every GitHub tool module receives. */
export type McpContext = PlatformMcpContext<Services>;

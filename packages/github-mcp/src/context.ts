import type { Services as GitHubServices } from "@scaffold/github-core";
import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";

// run(), serialize and the annotation presets live in platform-mcp; this file binds them to the
// services GitHub's tools use, so each tool module imports one place.
export { read, write } from "@scaffold/platform-mcp";

/**
 * The services GitHub's tools use: the platform's and GitHub's. Tasks are named through the link
 * registry (`task://`), so the tools need none of Tasker's services.
 */
export type Services = GitHubServices;

/** What every GitHub tool module receives. */
export type McpContext = PlatformMcpContext<Services>;

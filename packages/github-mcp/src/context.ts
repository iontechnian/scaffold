import type { AutomationTaskerServices, Services as GitHubServices } from "@scaffold/github-core";
import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";

// run(), serialize and the annotation presets live in platform-mcp; this file binds them to the
// services GitHub's tools use, so each tool module imports one place.
export { read, write } from "@scaffold/platform-mcp";

/**
 * The services GitHub's tools use: the platform's and GitHub's, plus the Tasker services the PR
 * automation calls (typed structurally by github-core, so this package doesn't import tasker-core),
 * which link and unlink start with the call's handle (decisions.md D67). Tasks are named through the
 * link registry (`task://`).
 */
export type Services = GitHubServices & AutomationTaskerServices;

/** What every GitHub tool module receives. */
export type McpContext = PlatformMcpContext<Services>;

import type { Services as RunnerServices } from "@scaffold/runner-core";
import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";

// The annotation presets live in platform-mcp; re-exported so each tool module imports one place.
export { read } from "@scaffold/platform-mcp";

/** The services the runner module's tools use: the platform's and its own. */
export type Services = RunnerServices;

/** What every runner tool module receives. */
export type McpContext = PlatformMcpContext<Services>;

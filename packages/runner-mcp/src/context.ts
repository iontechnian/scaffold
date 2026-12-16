import type { Services as RunnerServices } from "@scaffold/runner-core";
import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";

/** The services the runner module's tools use: the platform's and its own. */
export type Services = RunnerServices;

/** What every runner tool module receives. */
export type McpContext = PlatformMcpContext<Services>;

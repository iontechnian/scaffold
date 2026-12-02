import type { McpContext as PlatformMcpContext, McpHandle } from "@scaffold/platform-mcp";
import type { Services } from "@scaffold/tasker-core";

// run(), serialize and the annotation presets live in platform-mcp; this file binds them to the
// services Tasker's tools use (the platform's plus Tasker's), so each tool module imports one place.
export { serialize, read, write } from "@scaffold/platform-mcp";

/** This connection's identity as Tasker's tools see it: a `Scaffold` or `TaskerService` with Tasker loaded. */
export type TaskerHandle = McpHandle<Services>;

/** What every tool, resource and prompt module receives. */
export type McpContext = PlatformMcpContext<Services>;

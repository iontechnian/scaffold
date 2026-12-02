import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";
import type { Services } from "@scaffold/docs-core";

// run(), serialize and the annotation presets live in platform-mcp; this file binds them to the
// services Docs' tools use (the platform's plus Docs'), so each tool module imports one place.
export { serialize, read, write } from "@scaffold/platform-mcp";

/** What every Docs tool, resource and prompt module receives. */
export type McpContext = PlatformMcpContext<Services>;

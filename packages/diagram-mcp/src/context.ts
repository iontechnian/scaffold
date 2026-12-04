import type { DiagramServices } from "@scaffold/diagram-core";
import type { DocsServices } from "@scaffold/docs-core";
import type { PlatformServices } from "@scaffold/platform-core";
import type { McpContext as PlatformMcpContext } from "@scaffold/platform-mcp";

// run(), serialize and the annotation presets live in platform-mcp; this file binds them to the
// services Diagram's tools use, so each tool module imports one place.
export { read, ToolText, write } from "@scaffold/platform-mcp";

/**
 * The services Diagram's tools use: the platform's, Diagram's and Docs' (a diagram is a doc, so
 * `create_diagram` creates it through Docs). The server loads Docs whenever it loads Diagram.
 */
export type Services = PlatformServices & DocsServices & DiagramServices;

/** What every Diagram tool module receives. */
export type McpContext = PlatformMcpContext<Services>;

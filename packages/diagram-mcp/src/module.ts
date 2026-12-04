import type { McpModule } from "@scaffold/platform-mcp";
import type { Services } from "./context.js";
import { DIAGRAM_INSTRUCTIONS } from "./instructions.js";
import { registerDiagramTools } from "./tools/diagrams.js";

/**
 * Diagram as an MCP module (docs/suite/platform.md §7, diagram.md §5), composed by platform-mcp's
 * `createMcpServer(scaffold, modules)` after Docs'. One file per entity; register each with one line
 * here, in the order clients list them.
 */
export const diagramMcp: McpModule<Services> = {
  name: "diagram",
  instructions: DIAGRAM_INSTRUCTIONS,
  tools: [registerDiagramTools],
};

import type { McpModule } from "@scaffold/platform-mcp";
import type { Services } from "./context.js";

/**
 * The runner module's MCP part (docs/suite/runner.md §7, decisions.md D74), composed after GitHub's.
 * Empty for now, as GitHub's was before its first tool (GH-2): registering, heartbeats and assigning
 * spaces are HTTP and CLI only (D74 (2)). RUN-4 adds the read-only view of a task's runs, one file
 * per entity under `tools/`, registered here with one line, plus an instructions section.
 */
export const runnerMcp: McpModule<Services> = {
  name: "runner",
  instructions: "",
  tools: [],
};

import type { McpModule } from "@scaffold/platform-mcp";
import type { Services } from "./context.js";
import { RUNNER_INSTRUCTIONS } from "./instructions.js";
import { registerRunTools } from "./tools/runs.js";

/**
 * The runner module's MCP part (docs/suite/runner.md §7, decisions.md D74), composed after GitHub's:
 * the read-only view of a task's runs (RUN-4). Registering, heartbeats, assigning spaces and writing
 * runs are HTTP (and the CLI) only (D74 (2)). One file per entity under `tools/`; register each with
 * one line here.
 */
export const runnerMcp: McpModule<Services> = {
  name: "runner",
  instructions: RUNNER_INSTRUCTIONS,
  tools: [registerRunTools],
};

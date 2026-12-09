import type { McpModule } from "@scaffold/platform-mcp";
import type { Services } from "./context.js";
import { GITHUB_INSTRUCTIONS } from "./instructions.js";

/**
 * GitHub as an MCP module (docs/suite/platform.md §7, github.md §9), composed by platform-mcp's
 * `createMcpServer(scaffold, modules)` after Diagram's. One file per entity under `tools/`; register
 * each with one line here, in the order clients list them. No tools yet: GH-6 adds
 * `tools/pull-requests.ts` (`link_pull_request`, `unlink_pull_request`).
 */
export const githubMcp: McpModule<Services> = {
  name: "github",
  instructions: GITHUB_INSTRUCTIONS,
  tools: [],
};

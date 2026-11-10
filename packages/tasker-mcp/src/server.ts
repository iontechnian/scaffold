import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TaskerService } from "@scaffold/tasker-core";
import { createRun, type McpContext } from "./context.js";
import { INSTRUCTIONS } from "./instructions.js";
import { registerPlanGoalPrompt } from "./prompts/plan-goal.js";
import { registerReviewTaskPrompt } from "./prompts/review-task.js";
import { registerSpaceResource } from "./resources/space.js";
import { registerTaskResource } from "./resources/task.js";
import { registerActivityTools } from "./tools/activity.js";
import { registerActorTools } from "./tools/actors.js";
import { registerChecklistTools } from "./tools/checklists.js";
import { registerClaimTools } from "./tools/claims.js";
import { registerCommentTools } from "./tools/comments.js";
import { registerCustomFieldTools } from "./tools/custom-fields.js";
import { registerDependencyTools } from "./tools/dependencies.js";
import { registerListTools } from "./tools/lists.js";
import { registerOverviewTools } from "./tools/overview.js";
import { registerSpaceTools } from "./tools/spaces.js";
import { registerTaskTools } from "./tools/tasks.js";

export { INSTRUCTIONS };

/**
 * Builds the scaffold-tasker MCP server bound to one connection identity (`svc`).
 * Transport-agnostic: the stdio entry point and the HTTP server (/mcp) both use it.
 * Tools, resources and prompts live in one module per entity; register each with one line here.
 * The order below is the order clients list them in.
 */
export function createMcpServer(svc: TaskerService): McpServer {
  const server = new McpServer({ name: "scaffold-tasker", version: "0.2.0" }, { instructions: INSTRUCTIONS });
  const ctx: McpContext = { server, svc, run: createRun(svc) };

  // Tools
  registerOverviewTools(ctx);
  registerTaskTools(ctx);
  registerClaimTools(ctx);
  registerCommentTools(ctx);
  registerDependencyTools(ctx);
  registerActivityTools(ctx);
  registerSpaceTools(ctx);
  registerListTools(ctx);
  registerActorTools(ctx);
  registerChecklistTools(ctx);
  registerCustomFieldTools(ctx);

  // Resources: attachable context for clients (read-only, as this connection's identity)
  registerTaskResource(ctx);
  registerSpaceResource(ctx);

  // Prompts: fixed mechanics + the user's editable process (playbook), resolved per call
  registerPlanGoalPrompt(ctx);
  registerReviewTaskPrompt(ctx);

  return server;
}

import type { McpModule } from "@scaffold/platform-mcp";
import type { Services } from "@scaffold/tasker-core";
import { TASKER_INSTRUCTIONS } from "./instructions.js";
import { registerCustomPrompts } from "./prompts/custom.js";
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
import { registerEvidenceTools } from "./tools/evidence.js";
import { registerFolderTools } from "./tools/folders.js";
import { registerListTools } from "./tools/lists.js";
import { registerOverviewTools } from "./tools/overview.js";
import { registerPlaybookTools } from "./tools/playbooks.js";
import { registerSpaceTools } from "./tools/spaces.js";
import { registerTaskTools } from "./tools/tasks.js";

/**
 * Tasker as an MCP module (docs/suite/platform.md §7), composed by platform-mcp's
 * `createMcpServer(scaffold, modules)`. Tools, resources and prompts live in one file per entity;
 * register each with one line here, in the order clients list them.
 */
export const taskerMcp: McpModule<Services> = {
  name: "tasker",
  instructions: TASKER_INSTRUCTIONS,
  tools: [
    registerOverviewTools,
    registerTaskTools,
    registerClaimTools,
    registerCommentTools,
    registerDependencyTools,
    registerActivityTools,
    registerSpaceTools,
    registerListTools,
    registerFolderTools,
    registerActorTools,
    registerChecklistTools,
    registerCustomFieldTools,
    registerEvidenceTools,
    registerPlaybookTools,
  ],
  // Attachable context for clients (read-only, as this connection's identity)
  resources: [registerTaskResource, registerSpaceResource],
  // Fixed mechanics + the user's editable process (playbook), resolved per call
  prompts: [registerPlanGoalPrompt, registerReviewTaskPrompt],
  // The prompts admins defined (read from the database when the server is built), after every
  // module's own prompts, so a stored name never blocks one of theirs (D47)
  latePrompts: [registerCustomPrompts],
};

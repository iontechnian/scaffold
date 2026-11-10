import { actingAsShape, createSpaceShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

// Editing spaces and statuses is web-UI only until there are roles (TASKER-11).
export function registerSpaceTools({ server, run }: McpContext) {
  server.registerTool(
    "create_space",
    {
      title: "Create a space",
      description:
        "Create a top-level space (a project or area) with its own task key prefix, workflow statuses and lists. Only create a space when the work doesn't belong to an existing one.",
      inputSchema: { ...createSpaceShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.spaces.createSpace(a)),
  );
}

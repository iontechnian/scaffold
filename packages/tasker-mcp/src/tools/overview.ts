import { actingAsShape } from "@scaffold/tasker-core";
import { read, type McpContext } from "../context.js";

export function registerOverviewTools({ server, run }: McpContext) {
  server.registerTool(
    "get_overview",
    {
      title: "Workspace overview",
      description:
        "Start here. Returns who you are, all spaces (with descriptions) with their lists, statuses (name, category and description, if any) and task counts, known actors, your open tasks, and how many tasks are ready to start. Archived spaces are left out.",
      inputSchema: actingAsShape,
      annotations: read,
    },
    run((s) => s.services.overview.getOverview()),
  );
}

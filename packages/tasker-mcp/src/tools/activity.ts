import { actingAsShape, getActivityShape } from "@scaffold/tasker-core";
import { read, type McpContext } from "../context.js";

export function registerActivityTools({ server, run }: McpContext) {
  server.registerTool(
    "get_activity",
    {
      title: "Activity log",
      description:
        "Chronological audit log of who changed what. Filter by task, space or actor. Pass the returned `cursor` as `since` next time to fetch only new events.",
      inputSchema: { ...getActivityShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.activity.getActivity(a)),
  );
}

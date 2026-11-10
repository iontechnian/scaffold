import { actingAsShape, createListShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerListTools({ server, run }: McpContext) {
  server.registerTool(
    "create_list",
    {
      title: "Create a list",
      description: "Create a list inside a space to group related tasks (e.g. a feature, sprint or area).",
      inputSchema: { ...createListShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.lists.createList(a)),
  );
}

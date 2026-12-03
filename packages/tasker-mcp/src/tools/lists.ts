import { actingAsShape, createListShape, updateListShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerListTools({ server, run }: McpContext) {
  server.registerTool(
    "create_list",
    {
      title: "Create a list",
      description: "Create a list inside a space to group related tasks (e.g. a feature, sprint or area), optionally inside one of the space's folders.",
      inputSchema: { ...createListShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.lists.createList(a)),
  );

  server.registerTool(
    "update_list",
    {
      title: "Change a list",
      description:
        "Rename a list, edit its description or position, move it into a folder (`folder`) or out of one (`folder: null`), or archive / restore it. Its tasks stay in it; archiving only hides the list from get_overview and the sidebar.",
      inputSchema: { ...updateListShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.lists.updateList(a)),
  );
}

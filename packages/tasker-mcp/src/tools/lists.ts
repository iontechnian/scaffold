import { actingAsShape, createListShape, updateListShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerListTools({ server, run }: McpContext) {
  server.registerTool(
    "create_list",
    {
      title: "Create a list",
      description: "Create a list inside a space to group related tasks (e.g. a feature, sprint or area), optionally inside one of the space's folders, or as a milestone (`milestone: true`, with an optional `due_at`).",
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
        "Rename a list, edit its description or position, move it into a folder (`folder`) or out of one (`folder: null`), make it a milestone (`milestone: true`) or a plain list again (`milestone: false`), set its due date (`due_at`, null clears), or archive / restore it. Its tasks stay in it; archiving only hides the list from get_overview and the sidebar.",
      inputSchema: { ...updateListShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.lists.updateList(a)),
  );
}

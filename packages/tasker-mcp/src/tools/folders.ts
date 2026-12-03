import { actingAsShape, createFolderShape, updateFolderShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

/** Folders (TASKER-15): an optional level between a space and its lists. Lists move with update_list. */
export function registerFolderTools({ server, run }: McpContext) {
  server.registerTool(
    "create_folder",
    {
      title: "Create a folder",
      description:
        "Add a folder to a space to group related lists (e.g. one folder per release or area) when a space has many lists. Put lists in it with create_list or update_list (`folder`). Folders are optional; lists can stay directly in the space.",
      inputSchema: { ...createFolderShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.folders.createFolder(a)),
  );

  server.registerTool(
    "update_folder",
    {
      title: "Change a folder",
      description:
        "Rename a folder, edit its description or position, or archive / restore it. Archiving hides the folder and its lists from get_overview and the sidebar; their tasks are untouched and stay reachable by ref and filters.",
      inputSchema: { ...updateFolderShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.folders.updateFolder(a)),
  );
}

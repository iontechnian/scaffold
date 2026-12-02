import { attachShape, detachShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

// Listing and reordering are HTTP only: get_task shows a task's attachments.
export function registerAttachmentTools({ server, run }: McpContext) {
  server.registerTool(
    "attach",
    {
      title: "Attach a doc or file to a task",
      description:
        'Attach a doc (doc://KEY/SLUG) or a file (asset://ast_...) to a task ("TASKER-12" or task://TASKER-12), with an optional note saying why. get_task then lists it under `attachments`. CONFLICT if it is already attached.',
      inputSchema: { ...attachShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.attachments.attach(a)),
  );
  server.registerTool(
    "detach",
    {
      title: "Detach a doc or file from a task",
      description: "Remove an attachment from a task. The doc or file itself stays (it may be used elsewhere).",
      inputSchema: { ...detachShape, ...actingAsShape },
      annotations: { ...write, destructiveHint: true },
    },
    run((s, a) => s.services.attachments.detach(a)),
  );
}

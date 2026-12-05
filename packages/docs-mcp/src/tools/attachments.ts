import { attachShape, detachShape, listAttachmentsShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { read, write, type McpContext } from "../context.js";

// Reordering is HTTP only. get_task shows a task's attachments; list_attachments is for subjects
// with no read of their own, such as a milestone list (decisions.md D61).
export function registerAttachmentTools({ server, run }: McpContext) {
  server.registerTool(
    "attach",
    {
      title: "Attach a doc or file to a task or milestone",
      description:
        'Attach a doc (doc://KEY/SLUG) or a file (asset://ast_...) to a task ("TASKER-12" or task://TASKER-12) or a list such as a milestone (list://KEY/List name), with an optional note saying why. get_task then lists a task\'s under `attachments`, list_attachments a list\'s. CONFLICT if it is already attached.',
      inputSchema: { ...attachShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.attachments.attach(a)),
  );
  server.registerTool(
    "detach",
    {
      title: "Detach a doc or file from a task or milestone",
      description: "Remove an attachment from a task or list. The doc or file itself stays (it may be used elsewhere).",
      inputSchema: { ...detachShape, ...actingAsShape },
      annotations: { ...write, destructiveHint: true },
    },
    run((s, a) => s.services.attachments.detach(a)),
  );
  server.registerTool(
    "list_attachments",
    {
      title: "List the attachments of a task or milestone",
      description:
        "The docs and files attached to a list such as a milestone (list://KEY/List name), or to a task (get_task shows those too), in their order: each with its readable uri, kind, title and note.",
      inputSchema: { ...listAttachmentsShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.attachments.listAttachments(a)),
  );
}

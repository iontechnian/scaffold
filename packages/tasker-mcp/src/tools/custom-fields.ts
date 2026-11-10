import { actingAsShape, createFieldShape, updateFieldShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerCustomFieldTools({ server, run }: McpContext) {
  server.registerTool(
    "create_field",
    {
      title: "Define a custom field",
      description:
        "Add a typed custom field (text, number, select or date) to a space, e.g. Effort (number) or Area (select). Tasks then take values via `fields` on create_tasks / update_task, and query_tasks can filter on it. get_overview lists each space's fields; reuse an existing field rather than creating near-duplicates.",
      inputSchema: { ...createFieldShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.fields.createField(a)),
  );

  server.registerTool(
    "update_field",
    {
      title: "Change a custom field",
      description:
        "Rename a custom field, edit its description, position or select options, or archive / restore it. The type can't change. Removing a select option that tasks still use fails; archiving hides the field but keeps its values.",
      inputSchema: { ...updateFieldShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.fields.updateField(a)),
  );
}

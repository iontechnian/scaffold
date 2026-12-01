import { parseJson } from "@scaffold/platform-core";
import type { FieldDTO } from "./custom-field.dto.js";
import type { CustomFieldsTable } from "./custom-field.table.js";
import type { FieldType } from "./field-type.js";

export function fieldDto(f: CustomFieldsTable, spaceKey: string): FieldDTO {
  return {
    id: f.id,
    space: spaceKey,
    name: f.name,
    type: f.type as FieldType,
    options: parseJson<string[]>(f.options),
    description: f.description,
    position: f.position,
    archived: f.archived_at !== null,
  };
}

function describeField(f: CustomFieldsTable): string {
  const options = f.type === "select" ? `: ${(parseJson<string[]>(f.options) ?? []).join(" | ")}` : "";
  return `${f.name} (${f.type}${options})`;
}

/** Error hint listing a space's live fields with their types. */
export function fieldsHint(all: CustomFieldsTable[], spaceKey: string): string {
  const live = all.filter((f) => !f.archived_at);
  return live.length
    ? `Fields in ${spaceKey}: ${live.map(describeField).join(", ")}. Define new ones with create_field.`
    : `${spaceKey} has no custom fields yet; define one with create_field.`;
}

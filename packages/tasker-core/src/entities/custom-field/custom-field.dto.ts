import type { FieldType, FieldValue } from "./field-type.js";

export interface FieldDTO {
  id: string;
  space: string;
  name: string;
  type: FieldType;
  /** Allowed values (select fields only). */
  options: string[] | null;
  description: string | null;
  position: number;
  archived: boolean;
}

/** What custom fields add to a task summary and to task details (see TaskSummary, TaskDetail). */
export interface FieldsSummaryPart {
  /** Custom field values by field name; present only when the task has any. */
  fields?: Record<string, FieldValue>;
}

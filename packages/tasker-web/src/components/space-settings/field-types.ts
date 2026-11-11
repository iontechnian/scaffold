import type { FieldType } from "../../api";

/** Label per custom field type, in the order the "new field" type select lists them (mirrors FIELD_TYPES in tasker-core). */
export const FIELD_TYPE_LABEL: Record<FieldType, string> = { text: "Text", number: "Number", select: "Select", date: "Date" };
export const FIELD_TYPES = Object.keys(FIELD_TYPE_LABEL) as FieldType[];

export const FIELD_TYPES = ["text", "number", "select", "date"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
/** A stored custom field value as returned in DTOs: numbers as JSON numbers, everything else as text. */
export type FieldValue = string | number;

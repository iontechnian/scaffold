import { z } from "zod";
import { FIELD_TYPES } from "./field-type.js";

const fieldOptions = z
  .array(z.string().min(1).max(100))
  .max(200)
  .describe("Allowed values for a select field, in display order. Matching is case-insensitive; values are stored with this spelling.");

export const createFieldShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  name: z.string().min(1).max(60).describe('Field name, unique within the space (case-insensitive), e.g. "Effort".'),
  type: z.enum(FIELD_TYPES).describe("text | number | select | date. Can't be changed later."),
  options: fieldOptions.optional().describe("Required for select fields: the allowed values, in display order."),
  description: z.string().max(500).optional().describe("What the field means and how to fill it; agents read this."),
};

export const updateFieldShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  field: z.string().min(1).describe("Field name (case-insensitive) or id (fld_...)."),
  name: z.string().min(1).max(60).optional().describe("Rename the field. Values are kept."),
  options: fieldOptions.optional().describe("Replace a select field's options. Removing an option that tasks still use fails; change only the case to rename it."),
  description: z.string().max(500).nullable().optional().describe("null clears it."),
  position: z.number().int().min(0).optional().describe("Display order among the space's fields."),
  archived: z.boolean().optional().describe("Archive (hide) or restore the field. Stored values are kept."),
};

export const listFieldsShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  include_archived: z.boolean().optional().describe("Also list archived fields."),
};

export type CreateFieldInput = z.infer<z.ZodObject<typeof createFieldShape>>;
export type UpdateFieldInput = z.infer<z.ZodObject<typeof updateFieldShape>>;
export type ListFieldsInput = z.infer<z.ZodObject<typeof listFieldsShape>>;

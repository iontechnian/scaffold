import { z } from "zod";

export const createListShape = {
  space: z.string().describe("Space key (e.g. \"WEB\"), name, or id."),
  name: z.string().min(1).max(80),
  description: z.string().optional(),
  folder: z.string().min(1).optional().describe("Create the list inside this folder (name or id, in the same space). Omit to put it directly in the space."),
};

export const updateListShape = {
  list: z.string().min(1).describe('List id, name (with `space`), or "KEY/List name".'),
  space: z.string().optional().describe("Space key, name or id, when `list` is given by name."),
  name: z.string().min(1).max(80).optional().describe("Rename the list, unique within the space (case-insensitive). Its tasks stay in it."),
  description: z.string().max(500).nullable().optional().describe("null clears it."),
  folder: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe("Move the list into this folder (name or id, in the list's space), or null to move it out so it sits directly in the space."),
  position: z.number().int().min(0).optional().describe("Display order among the space's lists."),
  archived: z.boolean().optional().describe("Archive (hide from overviews) or restore the list. Its tasks are untouched."),
};

export const listListsShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  archived: z
    .boolean()
    .optional()
    .describe("true lists only the archived lists (to restore one with update_list); omitted or false lists the open ones, including those in an archived folder."),
};

export type CreateListInput = z.infer<z.ZodObject<typeof createListShape>>;
export type UpdateListInput = z.infer<z.ZodObject<typeof updateListShape>>;
export type ListListsInput = z.infer<z.ZodObject<typeof listListsShape>>;

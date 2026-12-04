import { describedText } from "@scaffold/platform-core";
import { z } from "zod";

export const collectionRef = z
  .string()
  .min(1)
  .describe('Collection key (e.g. "arch") or id ("col_...").');

const spaceLink = z
  .string()
  .min(1)
  .describe('Tasker space the collection belongs to, so a project\'s docs and tasks group together: its key ("WEB") or link ("space://WEB").');

const folderLink = z
  .string()
  .min(1)
  .describe(
    'Tasker folder of the collection\'s own space to show it in, beside that space\'s lists: its link ("folder://WEB/Releases" or "folder://fol_...") or just its name ("Releases"). Needs `space`; get_overview lists each space\'s folders.',
  );

export const createCollectionShape = {
  key: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9-]{1,19}$/, "2 to 20 letters, digits or hyphens, starting with a letter")
    .describe('Short key used in links, e.g. "arch" -> doc://arch/<page>. 2 to 20 letters, digits or hyphens, starting with a letter; stored lowercase. It never changes.'),
  name: z.string().min(1).max(80).describe('Human-readable name, e.g. "Architecture".'),
  description: z
    .string()
    .max(2000)
    .optional()
    .describe("What the collection is for and what belongs in it, read by agents deciding where a page goes."),
  space: spaceLink.optional(),
  folder: folderLink.optional(),
};

export const updateCollectionShape = {
  collection: collectionRef,
  name: z.string().min(1).max(80).optional().describe("New display name. The key never changes, because links depend on it."),
  description: describedText,
  space: spaceLink.nullable().optional().describe('Tasker space the collection belongs to: its key ("WEB") or link ("space://WEB"); null removes the link. Moving it to another space takes it out of its folder unless `folder` names one there.'),
  folder: folderLink
    .nullable()
    .optional()
    .describe(
      'Tasker folder of the collection\'s space to put it in: its link ("folder://WEB/Releases" or "folder://fol_...") or its name ("Releases"); null takes it out, to the space\'s root. Changing `space` without `folder` takes it out of its folder.',
    ),
  archived: z.boolean().optional().describe("true hides the collection from listings; false restores it."),
};

export const listCollectionsShape = {
  include_archived: z.boolean().optional().describe("Include archived collections (hidden by default)."),
  space: spaceLink.optional().describe('Only the collections of this Tasker space: its key ("WEB") or link ("space://WEB").'),
};

export type CreateCollectionInput = z.infer<z.ZodObject<typeof createCollectionShape>>;
export type UpdateCollectionInput = z.infer<z.ZodObject<typeof updateCollectionShape>>;
export type ListCollectionsInput = z.infer<z.ZodObject<typeof listCollectionsShape>>;

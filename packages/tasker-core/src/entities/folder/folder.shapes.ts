import { z } from "zod";

export const folderRef = z.string().min(1).describe('Folder name (case-insensitive, within the space), "KEY/Folder name" for the same space, or id (fol_...).');

export const createFolderShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  name: z.string().min(1).max(80).describe('Folder name, unique within the space (case-insensitive), e.g. "Releases".'),
  description: z.string().max(500).optional().describe("What the folder groups; agents read this."),
};

export const updateFolderShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  folder: folderRef,
  name: z.string().min(1).max(80).optional().describe("Rename the folder. Its lists stay in it."),
  description: z.string().max(500).nullable().optional().describe("null clears it."),
  position: z.number().int().min(0).optional().describe("Display order among the space's folders."),
  archived: z
    .boolean()
    .optional()
    .describe("Archive (hide the folder and its lists from overviews) or restore it. Tasks are untouched and stay reachable by ref and filters."),
};

// Used by GET /api/spaces/:space/folders (the web sidebar); no MCP tool lists folders yet (TASKER-44).
export const listFoldersShape = {
  space: z.string().describe('Space key (e.g. "WEB"), name, or id.'),
  archived: z
    .boolean()
    .optional()
    .describe("true: only the archived folders; omitted or false: only the open ones."),
};

export type CreateFolderInput = z.infer<z.ZodObject<typeof createFolderShape>>;
export type UpdateFolderInput = z.infer<z.ZodObject<typeof updateFolderShape>>;
export type ListFoldersInput = z.infer<z.ZodObject<typeof listFoldersShape>>;

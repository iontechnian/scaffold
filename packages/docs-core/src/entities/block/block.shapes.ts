import { z } from "zod";
import { docRef } from "../doc/doc.shapes.js";

/** The most blocks one resolve call takes. */
export const MAX_RESOLVE_BLOCKS = 100;
/** The longest block source one resolve call takes, in characters (a tasks block's YAML or an embed). */
export const MAX_BLOCK_SOURCE = 20_000;

/** `POST /api/docs/blocks/resolve` (docs/suite/docs.md §10.5): blocks' text resolved as the caller, as get_doc's `blocks` shows them. */
export const resolveBlocksShape = {
  page: docRef
    .optional()
    .describe("The page the blocks are on. Without `blocks`, every block in its stored text is resolved; with them, it says which page a diagram block's `owned` is about."),
  blocks: z
    .array(
      z.object({
        kind: z.string().min(1).describe('The block kind, e.g. "tasks" or "diagram".'),
        source: z.string().min(1).max(MAX_BLOCK_SOURCE).describe("The block's markdown as written: the whole ```tasks fence, or the ![caption](doc://...) embed."),
      }),
    )
    .min(1)
    .max(MAX_RESOLVE_BLOCKS)
    .optional()
    .describe("Block text to resolve (an unsaved draft renders like the saved page), each answered in order. Needs `page` when left out."),
};

export type ResolveBlocksInput = z.infer<z.ZodObject<typeof resolveBlocksShape>>;

import { z } from "zod";
import { collectionRef } from "../collection/collection.shapes.js";

export const searchDocsShape = {
  query: z
    .string()
    .min(1)
    .max(200)
    .describe('Words to find, case-insensitive (e.g. "deploy rollback"). A doc matches when every word is in its title or content; at most 8 words count.'),
  collection: collectionRef.optional().describe('Search only this collection (key, e.g. "arch", or id). Omit to search every collection.'),
  include_archived: z.boolean().optional().describe("Include archived docs, docs under an archived parent and docs in archived collections. Excluded by default."),
  limit: z.number().int().min(1).max(50).optional().describe("Most results to return (default 10)."),
};

export type SearchDocsInput = z.infer<z.ZodObject<typeof searchDocsShape>>;

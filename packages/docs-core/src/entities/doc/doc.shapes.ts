import { z } from "zod";
import { collectionRef } from "../collection/collection.shapes.js";

export const docRef = z
  .string()
  .min(1)
  .describe('The doc: its link ("doc://arch/system-overview" or "doc://doc_..."), "arch/system-overview", or its id ("doc_...").');

const parentRef = z
  .string()
  .min(1)
  .describe('Parent doc in the same collection: its slug ("overview"), link ("doc://arch/overview") or id. Omit for the top level.');

const slug = z
  .string()
  .min(1)
  .max(80)
  .describe('The doc\'s slug, used in its link (doc://KEY/<slug>): lowercase words joined by hyphens, e.g. "system-overview". Unique within the collection.');

const sectionSlug = z.string().min(1).max(200);

const position = z
  .number()
  .int()
  .min(-2_147_483_648)
  .max(2_147_483_647) // an integer column (int4 on Postgres)
  .describe("Sort order among its siblings (lower first). Omit to place it last.");

export const createDocShape = {
  collection: collectionRef,
  title: z.string().min(1).max(300).describe("Page title. The slug is made from it unless `slug` is given, and doesn't change when the title does."),
  content: z.string().optional().describe("The page's markdown. Omit for an empty page."),
  kind: z.string().optional().describe('"markdown" (default), "file" (an asset placed in the tree; implied by `asset`), or another kind a loaded module registers.'),
  asset: z
    .string()
    .min(1)
    .optional()
    .describe(
      'For a file doc: the asset to place in the tree, as its link ("asset://ast_...") from create_asset (or an upload). An asset whose upload hasn\'t finished can be used right away; its `status` stays "pending" (shown as uploading) until it does. Not for markdown pages, which embed assets with ![alt](asset://...).',
    ),
  parent: parentRef.optional(),
  slug: slug.optional(),
  position: position.optional(),
};

export const updateDocShape = {
  doc: docRef,
  expected_version: z.number().int().optional().describe("Optimistic lock: fail with CONFLICT if the doc changed since you read this version (get_doc's `version`)."),
  title: z.string().min(1).max(300).optional().describe("New title. The slug stays, so links keep working."),
  slug: slug.optional().describe("New slug. Links using the old slug stop working (no redirects), so only change it when asked to."),
  parent: parentRef.nullable().optional().describe("Move under this doc (same collection); null moves it to the top level. Moving under itself or its own descendant is refused."),
  position: position.optional().describe("New sort order among its siblings (lower first). On a move without it, the doc goes last."),
  content: z.string().optional().describe("Replaces the whole content. Not with `append` or `section`."),
  append: z.string().min(1).optional().describe("Appended to the end of the content, after a blank line. Not with `content` or `section`."),
  archived: z.boolean().optional().describe("true hides the doc and its subtree from the tree; false restores it. Its link keeps working."),
  section: sectionSlug.optional().describe("Replace this section (a heading slug from get_doc's outline) with `section_content`. Not with `content` or `append`."),
  owner: z
    .null()
    .optional()
    .describe("null detaches a diagram its page owns (get_doc's `owner`): it becomes a standalone diagram under the page in the tree, which can then be moved, archived and deleted on its own."),
  section_content: z
    .string()
    .optional()
    .describe("The section's new markdown, heading line included (as get_doc with `section` returns it, edited); its subsections are part of it. An empty string removes the section."),
};

export const getDocShape = {
  doc: docRef,
  section: sectionSlug.optional().describe("Return only this section (a heading slug from the outline, e.g. \"setup\"), with its subsections, instead of the outline."),
  full: z.boolean().optional().describe("Return the whole content however long it is. By default a long page returns only its outline."),
  blocks: z
    .boolean()
    .optional()
    .describe(
      "false: a cheaper read that doesn't resolve the page's blocks (live content such as a task list or a diagram written in the markdown); the outline and `blocks` then show only each block's kind, id, section and what is written in it. Default true.",
    ),
};

export const listDocTreeShape = {
  collection: collectionRef,
  include_archived: z.boolean().optional().describe("Include archived docs (hidden by default)."),
};

export type CreateDocInput = z.infer<z.ZodObject<typeof createDocShape>>;
export type UpdateDocInput = z.infer<z.ZodObject<typeof updateDocShape>>;
export type GetDocInput = z.infer<z.ZodObject<typeof getDocShape>>;
export type ListDocTreeInput = z.infer<z.ZodObject<typeof listDocTreeShape>>;

export const deleteDocShape = {
  doc: docRef.describe(
    'The archived doc to delete for good, with its whole subtree: its link ("doc://arch/old-notes" or "doc://doc_..."), "arch/old-notes", or its id ("doc_..."). Archive it first with update_doc `archived: true`.',
  ),
  expected_version: z.number().int().optional().describe("Optimistic lock: fail with CONFLICT if the doc changed since you read this version (get_doc's `version`)."),
};

export type DeleteDocInput = z.infer<z.ZodObject<typeof deleteDocShape>>;

/**
 * What `DocService.createOwnedDoc` takes (docs.md §10.4): not a tool's shape of its own, since
 * `create_diagram` with `page` reaches it through Diagram's `DiagramDocCreator`.
 */
export interface CreateOwnedDocInput {
  /** The owning markdown page, by link, `key/slug` or id. */
  page: string;
  title: string;
  /** The owned doc's kind ("diagram"). */
  kind: string;
  content?: string;
  /** false: don't append the embed to the page (the caller puts the returned `embed` where it wants). */
  embed?: boolean;
  /** The page's version, checked before it is changed (CONFLICT otherwise). */
  expected_version?: number;
}

import { collectionRef, createDocShape, deleteDocShape, getDocShape, listCollectionsShape, updateDocShape } from "@scaffold/docs-core";
import { actingAsShape, invalid } from "@scaffold/platform-core";
import { read, write, type McpContext } from "../context.js";

export function registerDocTools({ server, run }: McpContext) {
  server.registerTool(
    "list_docs",
    {
      title: "List docs",
      description:
        "Without `collection`: the docs collections with their keys, descriptions, the Tasker space each belongs to and the folder of that space it sits in; read the descriptions to decide where a page belongs. With `collection`: that collection's page tree (titles, slugs, links, kinds, child counts, versions), without content; read a page with get_doc.",
      inputSchema: {
        collection: collectionRef.optional().describe('Collection key (e.g. "arch") or id: list its page tree instead of the collections.'),
        include_archived: listCollectionsShape.include_archived.describe(
          "Without `collection`: include archived collections. With `collection`: include archived pages and their subtrees. Hidden by default.",
        ),
        space: listCollectionsShape.space.describe('Without `collection`: only the collections of this Tasker space, its key ("WEB") or link ("space://WEB").'),
        ...actingAsShape,
      },
      annotations: read,
    },
    run(async (s, a) => {
      if (a.collection === undefined) return { collections: await s.services.collections.listCollections(a) };
      if (a.space !== undefined) {
        throw invalid(
          "`space` filters the list of collections, so it can't go with `collection`.",
          "Drop `space` to list the collection's page tree, or drop `collection` to list the space's collections.",
        );
      }
      return s.services.docs.listTree({ collection: a.collection, include_archived: a.include_archived });
    }),
  );

  server.registerTool(
    "get_doc",
    {
      title: "Read a doc",
      description:
        "Read one doc: title, links (`uri` to show, `stable_uri` to store), parent and version. A markdown page comes with its outline (each heading's section slug, level and size in characters) and, when it is at most 8000 characters, its content; for a longer page, read the sections you need with `section` (or a link ending in #slug, e.g. from search_docs) rather than `full: true`. When the page (or section) embeds other docs with ![caption](doc://...), such as a diagram the web UI draws inline, `embeds` lists each with its `uri`, `kind` and `title` (or `missing: true`); read those with get_doc (a diagram with get_diagram). A page can hold blocks, live content written in its markdown (a fenced block whose info string names a block kind): the outline lists each under its section as a one-line `summary`, and `blocks` gives each block in what was returned (`id`, `kind`, `section`, `line` and what it contains, or an `error` in its place); a link ending in #block=<id> reads the section holding that block, and `blocks: false` skips resolving them. A file doc comes with its `asset` (media type, size, content_url); docs of other kinds with their own fields (a diagram: its `outline`, as get_diagram returns it, and its `document`). Pass `version` back to update_doc as `expected_version`.",
      inputSchema: { ...getDocShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.docs.getDoc(a.doc, undefined, { section: a.section, full: a.full, blocks: a.blocks })),
  );

  server.registerTool(
    "create_doc",
    {
      title: "Create a doc",
      description:
        "Create a markdown page in a collection, optionally under a parent page, or with `asset` a file doc that places an asset (from create_asset) in the tree. Its slug (doc://KEY/<slug>) is made from the title unless given, and doesn't change when the title does. Check list_docs first so you don't duplicate an existing page.",
      inputSchema: { ...createDocShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.docs.createDoc(a)),
  );

  server.registerTool(
    "update_doc",
    {
      title: "Update a doc",
      description:
        "Change a doc: title, slug, parent (move), position (reorder), archive, or content by `content` (replace all), `append`, or `section` + `section_content` (replace one section, heading included, leaving the rest of the page as it is). Pass `expected_version` from get_doc so you don't overwrite someone else's edit; on CONFLICT, re-read and merge. Docs have no version history, so replacing content loses the old text. Blocks the edit adds or changes are checked: a bad one is VALIDATION naming its line and section, with a hint listing the valid keys.",
      inputSchema: { ...updateDocShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.docs.updateDoc(a)),
  );

  server.registerTool(
    "delete_doc",
    {
      title: "Delete a doc for good",
      description:
        "Permanently delete an archived doc and its whole subtree (its children, theirs, ...). Admin only; there is no undo, so archive with update_doc instead unless you were asked to delete. Only an archived doc can be deleted (archive it first with update_doc `archived: true`). A file doc's asset is kept. Attachments and embeds that point at a deleted doc stay and show as missing; its slug is free again. Returns the deleted doc and its descendants. The exception is a diagram a page owns (get_doc's `owner`): it goes with its page, and alone only once the page no longer embeds it (get_doc's `diagrams` shows it `used: false`), by anyone who may edit the page, without archiving it first.",
      inputSchema: { ...deleteDocShape, ...actingAsShape },
      annotations: { ...write, destructiveHint: true },
    },
    run((s, a) => s.services.docs.delete(a)),
  );
}

import { createCollectionShape, updateCollectionShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

export function registerCollectionTools({ server, run }: McpContext) {
  server.registerTool(
    "create_collection",
    {
      title: "Create a docs collection",
      description:
        "Create a collection: a named group of docs with a short key used in links (doc://KEY/...). Give it a description saying what belongs in it. Check list_docs first and only create one when the content doesn't fit an existing collection.",
      inputSchema: { ...createCollectionShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.collections.createCollection(a)),
  );

  server.registerTool(
    "update_collection",
    {
      title: "Update a docs collection",
      description:
        "Change a collection: rename it, rewrite its description, link it to a Tasker space, put it in a folder of that space (shown beside the space's lists) or take it out with folder: null, archive or restore it. Its key never changes. Only the fields you pass change.",
      inputSchema: { ...updateCollectionShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.collections.updateCollection(a)),
  );
}

import { createCollectionShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { write, type McpContext } from "../context.js";

// Renaming, linking and archiving collections is web-UI only for now (PATCH /api/collections/:key), like space settings.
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
}

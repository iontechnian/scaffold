import { listCollectionsShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { read, type McpContext } from "../context.js";

export function registerDocTools({ server, run }: McpContext) {
  server.registerTool(
    "list_docs",
    {
      title: "List docs",
      description:
        "List the docs collections with their keys, descriptions and the Tasker space each belongs to. Read the descriptions to decide where a page belongs.",
      inputSchema: { ...listCollectionsShape, ...actingAsShape },
      annotations: read,
    },
    run(async (s, a) => ({ collections: await s.services.collections.listCollections(a) })),
  );
}

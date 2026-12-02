import { searchDocsShape } from "@scaffold/docs-core";
import { actingAsShape } from "@scaffold/platform-core";
import { read, type McpContext } from "../context.js";

export function registerDocSearchTools({ server, run }: McpContext) {
  server.registerTool(
    "search_docs",
    {
      title: "Search docs",
      description:
        "Find docs by words in their titles and markdown content (case-insensitive; every word must match), in every collection or one. Each result has the doc's link, the section the match is in (with a doc://KEY/SLUG#section link get_doc reads directly) and a short snippet. Archived docs are left out unless asked for.",
      inputSchema: { ...searchDocsShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.docSearch.searchDocs(a)),
  );
}

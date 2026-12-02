import { searchDocsShape } from "@scaffold/docs-core";
import { z } from "zod";
import type { App } from "../env.js";

/** `GET /api/docs/search?q=&collection=&include_archived=&limit=`: search_docs over HTTP. Mounted before `/api/docs/:id`. */
export function registerDocSearchRoutes(app: App) {
  app.get("/api/docs/search", async (c) => {
    const input = z.object(searchDocsShape).parse({
      query: c.req.query("q") ?? "",
      collection: c.req.query("collection") || undefined,
      include_archived: c.req.query("include_archived") === "true",
      limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
    });
    return c.json(await c.get("svc").services.docSearch.searchDocs(input));
  });
}

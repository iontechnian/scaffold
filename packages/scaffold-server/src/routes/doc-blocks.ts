import { resolveBlocksShape } from "@scaffold/docs-core";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * `POST /api/docs/blocks/resolve` (docs/suite/docs.md §10.5): block text (`blocks: [{ kind, source }]`)
 * or a page's stored blocks (`page`) resolved as the caller, as get_doc's `blocks` shows them, each
 * tasks block with its own `limit`; what the web renders a page's tasks blocks from. Mounted before
 * `/api/docs/:id`.
 */
export function registerDocBlockRoutes(app: App) {
  app.post("/api/docs/blocks/resolve", async (c) => c.json(await c.get("svc").services.blocks.resolve(await body(c, resolveBlocksShape))));
}

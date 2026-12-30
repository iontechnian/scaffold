import type { App } from "../env.js";
import { registerCollectionRoutes } from "./collections.js";
import { registerDocRoutes } from "./doc.js";
import { registerDocSearchRoutes } from "./doc-search.js";
import { registerDocBlockRoutes } from "./doc-blocks.js";
import { registerAssetRoutes } from "./assets.js";
import { registerUploadRoutes } from "./uploads.js";
import { registerAttachmentRoutes } from "./attachments.js";

/** Docs' /api routes, one line per entity. Routes are thin: they validate input and call `c.get("svc")`. */
export function registerDocsRoutes(app: App) {
  registerCollectionRoutes(app);
  registerDocSearchRoutes(app); // before registerDocRoutes, whose /api/docs/:id would take "search"
  registerDocBlockRoutes(app); // likewise before /api/docs/:id
  registerDocRoutes(app);
  registerAssetRoutes(app);
  registerUploadRoutes(app);
  registerAttachmentRoutes(app);
}

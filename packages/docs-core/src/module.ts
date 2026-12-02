import type { ScaffoldModule } from "@scaffold/platform-core";
import { createDocsServices, type DocsServices } from "./container.js";
import { migrations } from "./db/migrations/index.js";
import { docsRoot } from "./docs-root.js";

/**
 * Docs as a scaffold module (docs/suite/platform.md §3, docs/suite/docs.md): its migrations
 * (`docs/...`, run after Tasker's and the platform's) and its composition root. It needs nothing
 * from other modules yet: it reaches Tasker's spaces through the platform's link registry. The
 * `doc://` and `asset://` resolvers arrive with docs and assets (DOCS-2, DOCS-4).
 */
export const docsModule: ScaffoldModule<DocsServices> = {
  name: "docs",
  migrations,
  createServices: (root, scope, _needs, platform) => createDocsServices(docsRoot(root), scope, platform),
};

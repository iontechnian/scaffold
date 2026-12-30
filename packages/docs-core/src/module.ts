import type { ScaffoldModule } from "@scaffold/platform-core";
import { createDocsServices, type DocsServices } from "./container.js";
import { migrations } from "./db/migrations/index.js";
import { docsRoot } from "./docs-root.js";
import { AssetLinkResolver } from "./entities/asset/asset.links.js";
import { DocLinkResolver } from "./entities/doc/doc.links.js";
import type { DocsNeeds } from "./needs.js";

/**
 * Docs as a scaffold module (docs/suite/platform.md §3, docs/suite/docs.md): its migrations
 * (`docs/...`, run after Tasker's and the platform's) and its composition root. It reaches
 * Tasker's spaces through the platform's link registry, not through its needs. The
 * `doc://` resolver covers collections and docs, `asset://` stored files. Other
 * modules' doc kinds come in through its needs (`DocsNeeds`), and the `doc://` resolver uses them too.
 */
export const docsModule: ScaffoldModule<DocsServices, DocsNeeds> = {
  name: "docs",
  migrations,
  links: [new DocLinkResolver(), new AssetLinkResolver()],
  // Other modules' kinds check their own `#fragment`s (a diagram's `#node=api`; decisions.md D51),
  // and block kinds let markdown check `#block=<id>` (docs.md §10.1).
  linksWith: (needs) => [new DocLinkResolver(needs.kinds, needs.blocks), new AssetLinkResolver()],
  createServices: (root, scope, needs, platform) => createDocsServices(docsRoot(root), scope, platform, needs),
};

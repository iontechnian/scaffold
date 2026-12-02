/**
 * @scaffold/docs-core: Docs as a scaffold module (docs/suite/docs.md). One export line per unit;
 * table interfaces stay internal.
 */
export { docsModule } from "./module.js";
export type { DocsNeeds } from "./needs.js";
export { createDocsServices, type DocsServices, type Services } from "./container.js";
export { migrations as docsMigrations } from "./db/migrations/index.js";
export * from "./entities/index.js";
export * from "./blob/index.js";
export { docsRoot, type DocsRoot } from "./docs-root.js";

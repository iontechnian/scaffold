import type { DocKind } from "./entities/doc/doc-kind.js";

/**
 * What Docs takes from other modules (decisions.md D5), supplied by the composition with
 * `withNeeds(docsModule, { ... })`. Everything is optional, so `docsModule` can be loaded bare.
 */
export interface DocsNeeds {
  /** Doc kinds other modules own (diagram-core's `diagram`), added to Docs' `markdown` and `file`. */
  kinds?: readonly DocKind[];
}

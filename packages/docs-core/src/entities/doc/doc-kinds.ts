import { type DocKind, DocKindRegistry } from "./doc-kind.js";
import { fileKind } from "./file.kind.js";
import { markdownKind } from "./markdown.kind.js";

const registries = new WeakMap<readonly DocKind[], DocKindRegistry>();

/**
 * Every doc kind loaded: Docs' own (`markdown`, `file`), then those other modules contribute
 * through its needs (`DocsNeeds.kinds`). Built and checked once per list (the composition passes
 * the same one to every scope and to the `doc://` resolver), so a bad or duplicate kind fails on the
 * first scope, which `Scaffold.open` creates, and later callers reuse it.
 */
export function docKinds(contributed: readonly DocKind[]): DocKindRegistry {
  let registry = registries.get(contributed);
  if (!registry) registries.set(contributed, (registry = new DocKindRegistry([markdownKind, fileKind, ...contributed])));
  return registry;
}

/** No contributed kinds: what a bare `docsModule` loads. */
export const NO_KINDS: readonly DocKind[] = [];

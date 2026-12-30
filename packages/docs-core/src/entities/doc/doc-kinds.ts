import type { BlockKind } from "../block/block-kind.js";
import { blockKinds, NO_BLOCKS } from "../block/block-kinds.js";
import { type DocKind, DocKindRegistry } from "./doc-kind.js";
import { fileKind } from "./file.kind.js";
import { createMarkdownKind } from "./markdown.kind.js";

const registries = new WeakMap<readonly DocKind[], WeakMap<readonly BlockKind[], DocKindRegistry>>();

/**
 * Every doc kind loaded: Docs' own (`markdown`, `file`), then those other modules contribute
 * through its needs (`DocsNeeds.kinds`); markdown reads the block kinds contributed as
 * `DocsNeeds.blocks` (docs.md §10.2). Built and checked once per pair of lists (the composition
 * passes the same ones to every scope and to the `doc://` resolver), so a bad or duplicate kind
 * fails on the first scope, which `Scaffold.open` creates, and later callers reuse it.
 */
export function docKinds(contributed: readonly DocKind[], blocks: readonly BlockKind[] = NO_BLOCKS): DocKindRegistry {
  let byBlocks = registries.get(contributed);
  if (!byBlocks) registries.set(contributed, (byBlocks = new WeakMap()));
  let registry = byBlocks.get(blocks);
  if (!registry) byBlocks.set(blocks, (registry = new DocKindRegistry([createMarkdownKind(blockKinds(blocks)), fileKind, ...contributed])));
  return registry;
}

/** No contributed kinds: what a bare `docsModule` loads. */
export const NO_KINDS: readonly DocKind[] = [];

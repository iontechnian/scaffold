import { type BlockKind, BlockKindRegistry } from "./block-kind.js";
import { mermaidBlockKind } from "./mermaid.block.js";
import { tasksBlockKind } from "./tasks.block.js";

const registries = new WeakMap<readonly BlockKind[], BlockKindRegistry>();

/**
 * Every block kind loaded: Docs' own `tasks` and `mermaid` kinds, then those other modules contribute through
 * Docs' needs (`DocsNeeds.blocks`). Built and checked once per list, like `docKinds`.
 */
export function blockKinds(contributed: readonly BlockKind[]): BlockKindRegistry {
  let registry = registries.get(contributed);
  if (!registry) registries.set(contributed, (registry = new BlockKindRegistry([tasksBlockKind, mermaidBlockKind, ...contributed])));
  return registry;
}

/** No contributed block kinds: what a bare `docsModule` loads. */
export const NO_BLOCKS: readonly BlockKind[] = [];

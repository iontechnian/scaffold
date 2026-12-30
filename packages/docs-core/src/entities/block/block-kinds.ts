import { type BlockKind, BlockKindRegistry } from "./block-kind.js";

const registries = new WeakMap<readonly BlockKind[], BlockKindRegistry>();

/**
 * Every block kind loaded: those other modules contribute through Docs' needs (`DocsNeeds.blocks`;
 * Docs' own `tasks` kind joins them in DOCS-19). Built and checked once per list, like `docKinds`.
 */
export function blockKinds(contributed: readonly BlockKind[]): BlockKindRegistry {
  let registry = registries.get(contributed);
  if (!registry) registries.set(contributed, (registry = new BlockKindRegistry(contributed)));
  return registry;
}

/** No contributed block kinds: what a bare `docsModule` loads. */
export const NO_BLOCKS: readonly BlockKind[] = [];

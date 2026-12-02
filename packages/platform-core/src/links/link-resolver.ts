/**
 * The URI schemes a module owns (`task://`, `doc://`, ...), declared on its `ScaffoldModule`
 * (docs/suite/platform.md §5). Only the scheme names exist so far; PLAT-5 adds `parse` and the
 * batched `describe`, and the link registry `Scaffold.open` builds from every module's resolvers.
 */
export interface LinkResolver {
  /** Scheme names without "://", e.g. ["task", "space"]. */
  schemes: readonly string[];
}

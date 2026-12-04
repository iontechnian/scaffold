import type { ScaffoldModule } from "./scaffold-module.js";

/**
 * Supplies a module's needs, returning a module that needs nothing more and can go into
 * `Scaffold.open({ modules })`. The composition (the server, or a test with fakes) is the only place
 * that knows both the module and whatever implements its ports, e.g.
 * `withNeeds(taskerModule, { detailEnrichers: [attachmentsDetail] })`. A module whose link
 * resolvers depend on its needs declares `linksWith`, and the returned module carries those. Plain TypeScript: the
 * compiler checks `needs` against the module's declared `Needs`.
 */
export function withNeeds<S extends object, Needs extends object>(module: ScaffoldModule<S, Needs>, needs: Needs): ScaffoldModule<S> {
  const { linksWith, ...rest } = module;
  return {
    ...rest,
    // Resolvers that depend on the needs (`linksWith`) replace the bare module's `links`.
    ...(linksWith ? { links: linksWith(needs) } : {}),
    createServices: (root, scope, _none, platform) => module.createServices(root, scope, needs, platform),
  };
}

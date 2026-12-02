import type { ScaffoldModule } from "./scaffold-module.js";

/**
 * Supplies a module's needs, returning a module that needs nothing more and can go into
 * `Scaffold.open({ modules })`. The composition (the server, or a test with fakes) is the only place
 * that knows both the module and whatever implements its ports, e.g.
 * `withNeeds(taskerModule, { detailEnrichers: [attachmentsDetail] })`. Plain TypeScript: the
 * compiler checks `needs` against the module's declared `Needs`.
 */
export function withNeeds<S extends object, Needs extends object>(module: ScaffoldModule<S, Needs>, needs: Needs): ScaffoldModule<S> {
  return {
    ...module,
    createServices: (root, scope, _none, platform) => module.createServices(root, scope, needs, platform),
  };
}

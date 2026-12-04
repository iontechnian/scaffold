import type { Migration } from "kysely/migration";
import type { ActivitySubjectResolver } from "../entities/activity/activity-subject-resolver.js";
import type { ActorScope } from "../entities/actor/actor-scope.js";
import type { LinkResolver } from "../links/link-resolver.js";
import type { PlatformServices } from "./platform-services.js";
import type { Root } from "./root.js";

/**
 * How a tool plugs into the platform (docs/suite/platform.md §3): a plain object, no classes or
 * decorators. `Scaffold.open({ modules })` runs every module's migrations and, once per scope,
 * calls each `createServices` and merges the results into `scaffold.services`.
 *
 * - `S` is the module's services object; its keys must not collide with another module's or the
 *   platform's (`actors`, `tokens`, `tokenAccess`, `activity`, `links`), or `open` throws.
 * - `Needs` is what the module needs from other modules: ports and extension points it declares
 *   itself (D5). The composition (the server) supplies them with `withNeeds(module, needs)`. A module
 *   whose needs are all optional can be passed bare; one with required needs can't (a type error).
 */
export interface ScaffoldModule<S extends object, Needs extends object = {}> {
  /** "tasker", "docs", "diagram": also the prefix of its new migrations. */
  name: string;
  /** Keyed by the name the database records; new ones are `<name>/NNNN_...` (platform.md §4). */
  migrations: Record<string, Migration>;
  /** Resolvers for the URI schemes it owns (platform.md §5); `Scaffold.open` builds the link registry from them. */
  links?: readonly LinkResolver[];
  /**
   * Resolvers that depend on the module's needs, used in place of `links` once `withNeeds` supplies
   * them (Docs' `doc://` resolver checks a link's `#fragment` with the doc kind that owns it, and
   * other modules' kinds arrive through its needs; decisions.md D51). A module passed bare keeps
   * `links`. Called once per `withNeeds`, so it must not do I/O.
   */
  linksWith?: (needs: Needs) => readonly LinkResolver[];
  /**
   * Labels activity entries with the task and space they are about and resolves `get_activity`'s
   * task and space filters. Built once per `open`. At most one module provides it for now (Tasker);
   * PLAT-4 generalises activity subjects.
   */
  activitySubjects?: (root: Root<any>) => ActivitySubjectResolver;
  /**
   * Agent persona ids the module's own features use for everyone (Tasker's built-in prompts ask for
   * `planner` and `reviewer`). They are always shared: registering one never records an owner, and
   * any caller may act as it (decisions.md D48).
   */
  sharedPersonas?: readonly string[];
  /**
   * Wires the module's services for one actor scope. Runs per scope (per HTTP request), so no I/O
   * and only small allocations. `root.db` holds every module's tables; bind it to your own `DB`.
   * Declared as a property (not a method) so the compiler checks `needs` strictly.
   */
  createServices: (root: Root<any>, scope: ActorScope, needs: Needs, platform: PlatformServices) => S;
}

/** Any module whose needs are satisfied: what `Scaffold.open` accepts. */
export type ComposableModule = ScaffoldModule<object, {}>;

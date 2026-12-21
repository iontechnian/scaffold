import type { Db } from "../shared/db.js";
import { invalid, notFound, ScaffoldError } from "../shared/errors.js";
import type { LinkDescription } from "./link-description.js";
import type { LinkForm } from "./link-form.js";
import type { LinkResolver } from "./link-resolver.js";
import type { LinkTarget } from "./link-target.js";
import { splitLink, type ParsedLink } from "./parsed-link.js";
import { UNCHECKED_SCHEMES } from "./unchecked-schemes.js";

/** A module (or anything else) contributing resolvers: `name` is used in conflict messages. */
export interface LinkOwner {
  name: string;
  links?: readonly LinkResolver[];
}

/**
 * Every URI scheme the loaded modules own, and the way to parse, describe and normalize links
 * without importing the module that owns them (docs/suite/platform.md §5). `Scaffold.open` builds
 * one per open from every module's `links`; each scope's services expose it as `links`, and modules
 * hand it to their own services through the `platform` argument of `createServices`.
 *
 * Methods that read take an optional executor last: pass `trx` when calling inside a transaction
 * (the root handle would run outside it, on another connection); otherwise the root handle is used.
 */
export class LinkRegistry {
  private readonly resolvers = new Map<string, LinkResolver>();

  constructor(
    private readonly db: Db<any>,
    owners: readonly LinkOwner[],
  ) {
    const ownerOf = new Map<string, string>();
    for (const { name, links } of owners) {
      for (const resolver of links ?? []) {
        for (const scheme of resolver.schemes) {
          if (!/^[a-z][a-z0-9+.-]*$/.test(scheme)) {
            throw invalid(`Module "${name}" declares the link scheme "${scheme}", which isn't a valid scheme name.`, 'Use a lowercase name without "://", e.g. "task".');
          }
          const taken = UNCHECKED_SCHEMES.has(scheme) ? "the platform (accepted unchecked)" : ownerOf.get(scheme);
          if (taken === `module "${name}"`) {
            throw new ScaffoldError("CONFLICT", `Module "${name}" claims the link scheme "${scheme}" twice.`, "List each scheme once across the module's link resolvers.");
          }
          if (taken) {
            throw new ScaffoldError("CONFLICT", `Link scheme "${scheme}" is claimed by both ${taken} and module "${name}".`, "Each URI scheme belongs to one module; rename one of them.");
          }
          ownerOf.set(scheme, `module "${name}"`);
          this.resolvers.set(scheme, resolver);
        }
      }
    }
  }

  /** Every scheme a link may use, sorted: the modules' and the unchecked ones (`file`, `https`). */
  schemes(): string[] {
    return [...this.resolvers.keys(), ...UNCHECKED_SCHEMES.keys()].sort();
  }

  /** Checks that a link is well formed and its scheme known; throws a VALIDATION error with a hint otherwise. */
  parse(uri: string): ParsedLink {
    const link = splitLink(uri);
    if (UNCHECKED_SCHEMES.has(link.scheme)) return link;
    const resolver = this.resolvers.get(link.scheme);
    if (!resolver) {
      throw invalid(`Unknown link scheme "${link.scheme}" in "${uri}".`, `Known schemes: ${this.schemes().map((s) => `${s}://`).join(", ")}.`);
    }
    return { ...resolver.parse(uri), uri };
  }

  /**
   * Describes each link: whether its object exists, its kind and title, and both forms. Batched: one
   * resolver call per scheme, however many links (Tasker's resolvers make one query each). Throws
   * on the first malformed link or unknown scheme, before reading anything. Keyed by the URI as given.
   */
  async describe(uris: readonly string[], db: Db<any> = this.db): Promise<Map<string, LinkDescription>> {
    const byScheme = new Map<string, ParsedLink[]>();
    const seen = new Set<string>();
    for (const uri of uris) {
      if (seen.has(uri)) continue;
      seen.add(uri);
      const link = this.parse(uri);
      let group = byScheme.get(link.scheme);
      if (!group) byScheme.set(link.scheme, (group = []));
      group.push(link);
    }
    const found = new Map<string, LinkTarget>();
    for (const [scheme, links] of byScheme) {
      const resolver = this.resolvers.get(scheme);
      if (!resolver) continue;
      for (const [uri, target] of await resolver.describe(db, links)) found.set(uri, target);
    }
    const out = new Map<string, LinkDescription>();
    for (const links of byScheme.values()) {
      for (const link of links) out.set(link.uri, describeOne(link, found.get(link.uri)));
    }
    return out;
  }

  /**
   * Turns each link into one form: `stable` to store (`task://TASKER-12` becomes `task://tsk_...`),
   * `readable` to show (and back). Links that are already in that form, and unchecked links, come
   * back unchanged. A link to a missing object throws NOT_FOUND for `stable` (don't store a link to
   * nothing) and comes back as given for `readable` (show a dangling link as it was stored).
   */
  async normalize(uris: readonly string[], to: LinkForm, db: Db<any> = this.db): Promise<Map<string, string>> {
    const described = await this.describe(uris, db);
    const missing = [...described.values()].filter((d) => d.exists === false).map((d) => d.uri);
    if (to === "stable" && missing.length) {
      const general = "Check the references (e.g. with query_tasks or get_overview) and link to objects that exist.";
      // A scheme's own hint, once each, where its resolver gives one (`missingHint`).
      const hints = [...new Set([...described.values()].filter((d) => d.exists === false).map((d) => this.resolvers.get(d.scheme)?.missingHint ?? general))];
      throw notFound(`Linked object${missing.length > 1 ? "s" : ""} ${missing.map((u) => `"${u}"`).join(", ")}`, hints.join(" "));
    }
    const out = new Map<string, string>();
    for (const d of described.values()) out.set(d.uri, d[to] ?? d.uri);
    return out;
  }
}

function describeOne(link: ParsedLink, target: LinkTarget | undefined): LinkDescription {
  const base = { uri: link.uri, scheme: link.scheme };
  const unchecked = UNCHECKED_SCHEMES.get(link.scheme);
  if (unchecked) return { ...base, checked: false, exists: null, kind: unchecked, title: null, stable: link.uri, readable: link.uri };
  if (!target) return { ...base, checked: true, exists: false, kind: null, title: null, stable: null, readable: null };
  return {
    ...base,
    checked: true,
    exists: true,
    kind: target.kind,
    title: target.title,
    stable: target.stable,
    readable: target.readable,
    ...(target.parent !== undefined ? { parent: target.parent } : {}),
    ...(target.archived ? { archived: true } : {}),
  };
}

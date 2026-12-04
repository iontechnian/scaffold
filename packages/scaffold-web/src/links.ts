import { selectionOfFragment } from "@scaffold/diagram-web/fragment";
import { defaultFilters } from "./filters";
import { readRoute, routeHash, writeRoute, type Route } from "./route";

/**
 * Where a link to another tool's object opens in the app (docs/suite/platform.md §5): one entry per
 * URI scheme, given the link's target (and fragment, if any), returning the route to go to, or null
 * when this form of the link has no screen. Each module adds its schemes here, one line each.
 * Schemes not listed render as text.
 * A Map, not an object literal, so schemes like `valueOf://` or `__proto__://` don't find built-ins.
 */
/** Docs' route with nothing open yet; the drawer closes, since Docs replaces the board under it. */
const DOCS: Partial<Route> = { view: "docs", collection: undefined, doc: undefined, section: undefined, asset: undefined, task: undefined };

function docRoute(target: string, fragment: string | null): Partial<Route> | null {
  // A markdown page's heading, or one node or arrow of a diagram (#node=api), which the diagram selects and centres.
  const section = fragment && (/^[a-z0-9-]+$/.test(fragment) || selectionOfFragment(fragment)) ? fragment : undefined;
  if (/^doc_[0-9a-z]+$/.test(target)) return { ...DOCS, doc: target, section };
  const m = /^([a-z][a-z0-9-]{1,19})\/(?:([a-z0-9]+(?:-[a-z0-9]+)*|doc_[0-9a-z]+))?$/i.exec(target);
  if (!m) return null;
  const collection = m[1]!.toLowerCase();
  return m[2] ? { ...DOCS, collection, doc: m[2].startsWith("doc_") ? m[2] : m[2].toLowerCase(), section } : { ...DOCS, collection };
}

const LINK_ROUTES = new Map<string, (target: string, fragment: string | null) => Partial<Route> | null>([
  // The drawer opens over whatever is on screen. A readable ref is uppercased (task://web-12 shows as
  // WEB-12); a tsk_ id works too, and the drawer replaces it with the ref once the task has loaded.
  ["task", (ref) => (/^tsk_[a-z0-9]+$/i.test(ref) ? { task: ref } : /^[a-z][a-z0-9]*-\d+$/i.test(ref) ? { task: ref.toUpperCase() } : null)],
  // The board. Only the readable form (space://KEY): the app routes spaces by key, not spc_ id.
  ["space", (key) => (/^spc_/i.test(key) || !/^[a-z][a-z0-9]*$/i.test(key) ? null : { view: "space", space: key.toUpperCase(), list: undefined, task: undefined, saved: undefined, filters: defaultFilters() })],
  // Docs: a collection (doc://arch/), a page by slug or id (doc://arch/overview, doc://arch/doc_..., doc://doc_...),
  // with #heading scrolling to that section, or #node=id / #edge=id selecting that part of a diagram.
  ["doc", docRoute],
  // A stored file, shown in Docs' asset viewer (its content URL needs a signature the server hands out).
  ["asset", (id, fragment) => (/^ast_[0-9a-z]+$/.test(id) && fragment === null ? { ...DOCS, asset: id } : null)],
]);

/** The schemes the app can open, for finding links in text. */
export const LINK_SCHEMES = [...LINK_ROUTES.keys()];

/** What a link changes in a route, or null when the app has no screen for it. */
function linkPatch(uri: string): Partial<Route> | null {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^#\s]+)(?:#(\S*))?$/i.exec(uri.trim());
  const open = m && LINK_ROUTES.get(m[1]!.toLowerCase());
  return open ? open(m[2]!, m[3] ?? null) : null;
}

/** The route a link opens, applied to the current one, or null when the app has no screen for it. */
export function linkRoute(uri: string): Route | null {
  const patch = linkPatch(uri);
  return patch ? { ...readRoute(), ...patch } : null;
}

/**
 * The href for a link (a URL hash), or null when the app can't open it. Built from the link alone,
 * over the app's default route, so a copied link or one opened in a new tab doesn't carry whatever
 * view and filters were on screen when it was rendered. A plain click goes through `followLink`.
 */
export function linkHref(uri: string): string | null {
  const patch = linkPatch(uri);
  return patch ? routeHash({ view: "all", mode: "board", filters: defaultFilters(), ...patch }) : null;
}

/**
 * Opens a link in the app. Computed at click time, so it applies to whatever is on screen now. A link
 * to what the address already shows still counts as a navigation (the browser fires no `hashchange`
 * for an unchanged hash, so one is sent): following `#node=api` again centres that node again.
 */
export function followLink(uri: string): boolean {
  const route = linkRoute(uri);
  if (!route) return false;
  if (routeHash(route) === location.hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else writeRoute(route);
  return true;
}

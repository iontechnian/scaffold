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

/** A space board, with no task, saved view or filters from before. */
const BOARD: Partial<Route> = { view: "space", list: undefined, task: undefined, saved: undefined };

/**
 * A list or folder link's target (SCAFF-15, decisions.md D59 and D61): `KEY/Name` (any case; the name
 * may hold spaces and slashes) or the object's id. The route carries it as given, the name or an id
 * with no space, and `link-targets.ts` settles it on the space key and ids once the overview is loaded.
 */
function spaceObject(target: string, id: RegExp): { space?: string; ref: string } | null {
  if (id.test(target)) return { ref: target };
  const m = /^([a-z][a-z0-9]*)\/(.+)$/i.exec(target);
  const name = m?.[2]!.trim();
  return name ? { space: m![1]!.toUpperCase(), ref: name } : null;
}

/**
 * Where a link goes: a route in the app, or, for an object that lives elsewhere (a pull request on
 * GitHub), an outside URL, which opens in a new tab.
 */
type LinkTarget = Partial<Route> | { external: string };

/** A pull request's readable link, `github-pr://owner/repo/42`, on GitHub (GH-12, github.md §5); the stable `github-pr://ghp_...` form needs the server, so it has none. */
function githubPr(target: string, fragment: string | null): LinkTarget | null {
  const m = /^([a-z0-9_](?:[a-z0-9_-]{0,38}))\/([a-z0-9._-]{1,100})\/([1-9]\d{0,9})$/i.exec(target);
  if (!m || fragment !== null || /^\.\.?$/.test(m[2]!)) return null;
  return { external: `https://github.com/${m[1]}/${m[2]}/pull/${m[3]}` };
}

const LINK_ROUTES = new Map<string, (target: string, fragment: string | null) => LinkTarget | null>([
  // The drawer opens over whatever is on screen. A readable ref is uppercased (task://web-12 shows as
  // WEB-12); a tsk_ id works too, and the drawer replaces it with the ref once the task has loaded.
  ["task", (ref) => (/^tsk_[a-z0-9]+$/i.test(ref) ? { task: ref } : /^[a-z][a-z0-9]*-\d+$/i.test(ref) ? { task: ref.toUpperCase() } : null)],
  // The board. Only the readable form (space://KEY): the app routes spaces by key, not spc_ id.
  ["space", (key) => (/^spc_/i.test(key) || !/^[a-z][a-z0-9]*$/i.test(key) ? null : { ...BOARD, space: key.toUpperCase(), filters: defaultFilters() })],
  // A list's board (list://WEB/Beta launch, list://lst_...), and a space's board filtered to a folder (folder://WEB/Design, folder://fol_...).
  ["list", (target, fragment) => {
    const o = fragment === null ? spaceObject(target, /^lst_[0-9a-z]+$/) : null;
    return o && { ...BOARD, space: o.space, list: o.ref, filters: defaultFilters() };
  }],
  ["folder", (target, fragment) => {
    const o = fragment === null ? spaceObject(target, /^fol_[0-9a-z]+$/) : null;
    return o && { ...BOARD, space: o.space, filters: { ...defaultFilters(), folder: o.ref } };
  }],
  // Docs: a collection (doc://arch/), a page by slug or id (doc://arch/overview, doc://arch/doc_..., doc://doc_...),
  // with #heading scrolling to that section, or #node=id / #edge=id selecting that part of a diagram.
  ["doc", docRoute],
  // A stored file, shown in Docs' asset viewer (its content URL needs a signature the server hands out).
  ["asset", (id, fragment) => (/^ast_[0-9a-z]+$/.test(id) && fragment === null ? { ...DOCS, asset: id } : null)],
  // A pull request, opened on GitHub.
  ["github-pr", githubPr],
]);

/** The schemes the app can open, for finding links in text. */
export const LINK_SCHEMES = [...LINK_ROUTES.keys()];

/** Where a link goes, or null when the app has no screen or outside URL for it. */
function linkTarget(uri: string): LinkTarget | null {
  // The target may hold literal spaces (list://WEB/Beta launch, as a diagram stores it), but no tabs,
  // line breaks or other control characters; each scheme checks the rest of its own.
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^#\p{Cc}]+)(?:#([^\s\p{Cc}]*))?$/iu.exec(uri.trim());
  const open = m && LINK_ROUTES.get(m[1]!.toLowerCase());
  return open ? open(m[2]!, m[3] ?? null) : null;
}

const outside = (t: LinkTarget | null): t is { external: string } => !!t && "external" in t;

/** The route a link opens, applied to the current one, or null when the app has no screen for it (an outside link has none). */
export function linkRoute(uri: string): Route | null {
  const t = linkTarget(uri);
  return t && !outside(t) ? { ...readRoute(), ...t } : null;
}

/**
 * The href for a link (a URL hash, or the outside URL), or null when the app can't open it. Built from the link alone,
 * over the app's default route, so a copied link or one opened in a new tab doesn't carry whatever
 * view and filters were on screen when it was rendered. A plain click goes through `followLink`.
 */
export function linkHref(uri: string): string | null {
  const t = linkTarget(uri);
  if (outside(t)) return t.external;
  return t ? routeHash({ view: "all", mode: "board", filters: defaultFilters(), ...t }) : null;
}

/**
 * Opens a link in the app, or an outside one (a pull request) in a new tab. Computed at click time, so it applies to whatever is on screen now. A link
 * to what the address already shows still counts as a navigation (the browser fires no `hashchange`
 * for an unchanged hash, so one is sent): following `#node=api` again centres that node again.
 */
export function followLink(uri: string): boolean {
  const t = linkTarget(uri);
  if (outside(t)) {
    window.open(t.external, "_blank", "noopener,noreferrer");
    return true;
  }
  const route = linkRoute(uri);
  if (!route) return false;
  if (routeHash(route) === location.hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else writeRoute(route);
  return true;
}

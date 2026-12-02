import { invalid, splitLink, type ParsedLink } from "@scaffold/platform-core";
import { DOC_ID } from "./doc-uri.js";

/** A collection key as written in a link: any case, matched lowercase. */
const KEY = /^[A-Za-z][A-Za-z0-9-]{1,19}$/;
/** A slug as written in a link: any case, matched lowercase. */
const SLUG = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
/** A fragment: a heading slug, or a diagram's `node=id` (DIAG). The resolver checks heading slugs against the page's outline. */
const FRAGMENT = /^\S+$/;

/** What a `doc://` link points at. Keys and slugs are lowercased; ids are as given. */
export type DocTarget =
  | { type: "collection"; key: string }
  | { type: "id"; id: string; fragment: string | null }
  | { type: "path"; key: string; slug: string; fragment: string | null }
  | { type: "path-id"; key: string; id: string; fragment: string | null };

export const DOC_LINK_FORMS =
  'Use doc://KEY/ for a collection (e.g. "doc://arch/"), doc://KEY/SLUG for a doc (e.g. "doc://arch/system-overview", optionally with "#heading-slug"), or doc://<doc id> (e.g. "doc://doc_...").';

/** Splits and checks a `doc://` link; VALIDATION with the accepted forms otherwise. */
export function parseDocLink(uri: string): { link: ParsedLink; target: DocTarget } {
  const link = splitLink(uri);
  const bad = () => invalid(`"${uri}" is not a doc link.`, DOC_LINK_FORMS);
  if (link.scheme !== "doc") throw bad();
  const { fragment } = link;
  if (fragment !== null && !FRAGMENT.test(fragment)) throw bad();
  if (DOC_ID.test(link.target)) return { link, target: { type: "id", id: link.target, fragment } };
  const slash = link.target.indexOf("/");
  const key = link.target.slice(0, slash);
  const rest = link.target.slice(slash + 1);
  if (slash < 0 || !KEY.test(key)) {
    if (KEY.test(link.target)) throw invalid(`"${uri}" is missing the "/" after the collection key.`, `A collection's link ends in "/": "doc://${link.target.toLowerCase()}/".`);
    throw bad();
  }
  if (rest === "") {
    if (fragment !== null) throw bad();
    return { link, target: { type: "collection", key: key.toLowerCase() } };
  }
  if (DOC_ID.test(rest)) return { link, target: { type: "path-id", key: key.toLowerCase(), id: rest, fragment } };
  if (SLUG.test(rest)) return { link, target: { type: "path", key: key.toLowerCase(), slug: rest.toLowerCase(), fragment } };
  throw bad();
}

import { invalid } from "../../shared/errors.js";
import { splitLink, type ParsedLink } from "../../links/parsed-link.js";

/** A prefix that names only a scheme, such as "task://": every entry about that kind of object. */
const BARE_SCHEME = /^[a-z][a-z0-9+.-]*:\/\/$/;

/**
 * Checks an activity subject URI (decisions.md D28) before it is stored (`use: "log"`) or filtered
 * by (`use: "filter"`), so that what the logger stores is what the filter can find. Both refuse a
 * scheme that isn't written in lowercase (stored URIs match case-sensitively, and the filter only
 * accepts lowercase schemes) and a `#fragment` (activity is recorded per object). A filter may also
 * be a bare scheme prefix ("task://"), for which this returns null; anything else must be a link.
 */
export function splitSubject(subject: string, use: "log" | "filter"): ParsedLink | null {
  if (use === "filter" && BARE_SCHEME.test(subject)) return null;
  const link = splitLink(subject);
  const written = subject.slice(0, link.scheme.length);
  if (written !== link.scheme) {
    const fixed = link.scheme + subject.slice(link.scheme.length);
    throw invalid(`The scheme of the activity subject "${subject}" isn't lowercase, so it could never match.`, `Write the scheme in lowercase: "${fixed}".`);
  }
  if (link.fragment !== null) {
    // A trailing "/" (a filter prefix) is kept, so the hint names exactly what is dropped.
    const hash = subject.indexOf("#");
    const keepSlash = subject.endsWith("/") && !subject.slice(0, hash).endsWith("/");
    const dropped = subject.slice(hash, keepSlash ? -1 : undefined);
    const whole = subject.slice(0, hash) + (keepSlash ? "/" : "");
    const doing = use === "filter" ? "filter by" : "log the entry under";
    throw invalid(
      `Activity is recorded per object, so the fragment in "${subject}" can never match.`,
      `Drop the "${dropped}" part: ${doing} "${whole}".`,
    );
  }
  return link;
}

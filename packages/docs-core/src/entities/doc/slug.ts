/** A doc slug as stored: lowercase letters and digits in words joined by single hyphens, at most 80 characters. */
export const DOC_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_SLUG = 80;
/** Slugs made from titles are cut to this many characters, at a word boundary where possible. */
const TITLE_SLUG = 60;

/** "Système: overview & API!" becomes "systeme-overview-api"; a title with no letters or digits becomes "page". */
export function slugify(title: string): string {
  const words = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!words) return "page";
  if (words.length <= TITLE_SLUG) return words;
  const cut = words.slice(0, TITLE_SLUG + 1);
  const end = cut.lastIndexOf("-");
  return (end > 0 ? cut.slice(0, end) : cut.slice(0, TITLE_SLUG)).replace(/-+$/, "");
}

/** The first of `base`, `base-2`, `base-3`, ... that `taken` doesn't hold. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

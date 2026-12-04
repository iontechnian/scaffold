import { invalid } from "@scaffold/platform-core";
import { findSection, outline, parseSections, replaceSection, sectionDto } from "../markdown/sections.js";
import type { DocKind } from "./doc-kind.js";

/** The largest markdown page stored, in characters. Long pages are read by section, but there is still a ceiling. */
export const MAX_MARKDOWN = 1_000_000;
/** Pages up to this many characters come with their content by default; longer ones with their outline only (decisions.md D11). */
export const INLINE_CONTENT = 8_000;

/** A markdown page: the default kind. Read by outline and section (docs/suite/docs.md §5). */
export const markdownKind: DocKind = {
  name: "markdown",
  viewer: "markdown",
  description: "A markdown page.",
  appendable: true,
  creatable: true,
  content(content) {
    const text = content ?? "";
    if (text.length > MAX_MARKDOWN) {
      throw invalid(`The page is ${text.length} characters; the most a page holds is ${MAX_MARKDOWN}.`, "Split the content into several pages, nested under one parent.");
    }
    return text;
  },
  read(row, view = {}) {
    const content = row.content ?? "";
    const sections = parseSections(content);
    if (view.section !== undefined) return { size: content.length, section: sectionDto(content, findSection(content, view.section, sections)) };
    const toc = outline(content, sections);
    if (view.full || content.length <= INLINE_CONTENT) return { size: content.length, outline: toc, content };
    return {
      size: content.length,
      outline: toc,
      content_omitted: `The page is ${content.length} characters, over the ${INLINE_CONTENT} returned by default. Read one section with \`section\` (a slug from the outline), or all of it with full: true.`,
    };
  },
  replaceSection,
  /** A fragment is a heading slug from the page's outline, matched in any case and shown lowercase. */
  fragments(content) {
    const slugs = new Set(parseSections(content ?? "").map((s) => s.slug));
    return (fragment) => {
      const slug = fragment.toLowerCase();
      return slugs.has(slug) ? { fragment: slug } : null;
    };
  },
};

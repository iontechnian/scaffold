import type { OutlineEntry } from "../../api";

/** A heading as rendered: its level, its text, and whether it sits in a quote or a list item. */
export interface RenderedHeading {
  level: number;
  text: string;
  nested: boolean;
}

/** Heading text compared loosely: letters and digits only, so markdown marks and entities don't matter. */
const comparable = (text: string) => text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Which outline entry (get_doc's, the server's sections) each rendered heading is, or null for one
 * that isn't a section. The server reads only top-level headings, while `marked` also renders those
 * in quotes, list items and raw HTML, so pairing them by position would shift every slug after such
 * a heading. Instead a heading pairs with the next outline entry of the same level and text, and
 * one that matches none is skipped; nested headings are never sections.
 */
export function matchHeadings(headings: readonly RenderedHeading[], outline: readonly OutlineEntry[]): (OutlineEntry | null)[] {
  let next = 0;
  return headings.map((h) => {
    if (h.nested) return null;
    const text = comparable(h.text);
    for (let i = next; i < outline.length; i++) {
      const entry = outline[i]!;
      if (entry.level === h.level && comparable(entry.title) === text) {
        next = i + 1;
        return entry;
      }
    }
    return null;
  });
}

/** A heading element's text as the server reads its title: an image counts as its alt text. */
function headingText(h: HTMLElement): string {
  let text = "";
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) text += n.textContent;
    else if (n instanceof HTMLImageElement) text += n.alt;
    else if (!(n instanceof HTMLElement && n.classList.contains("heading-anchor"))) n.childNodes.forEach(walk);
  };
  walk(h);
  return text;
}

/** The headings rendered in `root`, in order, each with what matchHeadings needs. */
export function renderedHeadings(root: HTMLElement): { el: HTMLElement; heading: RenderedHeading }[] {
  return [...root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")].map((el) => {
    const quoted = el.parentElement?.closest("blockquote, li");
    return { el, heading: { level: Number(el.tagName[1]), text: headingText(el), nested: !!quoted && root.contains(quoted) } };
  });
}

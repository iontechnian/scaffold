import { useLayoutEffect, useRef } from "react";
import type { OutlineEntry } from "../../api";
import { linkHref } from "../../links";
import { Markdown } from "../../util";

interface Props {
  content: string;
  /** The page's headings with their section slugs, in order (get_doc's outline). */
  outline: OutlineEntry[];
  /** The page's readable link, e.g. doc://arch/overview, for each heading's own link. */
  uri: string;
  /** The section to scroll to (a heading slug). */
  section: string | undefined;
}

/**
 * A markdown page. Each heading gets the slug the server gives its section (`data-section`) and a
 * `#` link to `doc://key/slug#section`, so section links from agents (`get_doc`'s outline,
 * search_docs) land on the heading. The slugs come from the server's outline rather than being
 * recomputed here, so the two can't disagree.
 */
export function MarkdownPage({ content, outline, uri, section }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const headings = [...(ref.current?.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6") ?? [])];
    headings.forEach((h, i) => {
      const entry = outline[i];
      if (!entry || h.dataset.section === entry.slug) return;
      h.dataset.section = entry.slug;
      const link = `${uri}#${entry.slug}`;
      const a = Object.assign(document.createElement("a"), { className: "heading-anchor", href: linkHref(link) ?? "#", textContent: "#", title: link });
      a.setAttribute("data-link", link);
      a.setAttribute("aria-label", `Link to section ${entry.title}`);
      h.append(a);
    });
  }, [content, outline, uri]);

  // Scrolls to the section, and again as embedded images and videos above it load and push it down,
  // until the reader scrolls themselves.
  useLayoutEffect(() => {
    const root = ref.current;
    const target = section ? root?.querySelector(`[data-section="${CSS.escape(section)}"]`) : null;
    if (!root || !target) {
      root?.closest(".doc-scroll")?.scrollTo({ top: 0 });
      return;
    }
    target.scrollIntoView({ block: "start" });
    const follow = () => target.scrollIntoView({ block: "start" });
    const stop = () => {
      root.removeEventListener("load", follow, true);
      root.removeEventListener("loadedmetadata", follow, true);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("touchmove", stop);
    };
    root.addEventListener("load", follow, true);
    root.addEventListener("loadedmetadata", follow, true);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("keydown", stop);
    window.addEventListener("touchmove", stop, { passive: true });
    return stop;
  }, [section, content]);

  return (
    <div ref={ref}>
      <Markdown text={content} className="doc-md" />
    </div>
  );
}

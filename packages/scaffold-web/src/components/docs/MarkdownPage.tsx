import { useLayoutEffect, useMemo, useRef } from "react";
import type { OutlineEntry } from "../../api";
import { parseBlockSection } from "../../diagram-blocks";
import { EmbedFocus } from "../../embed-focus";
import { linkHref } from "../../links";
import { Markdown } from "../../util";
import { matchHeadings, renderedHeadings } from "./heading-anchors";

/** How long the scroll to a section follows its target's size changes as the page lays out. */
const SETTLE_MS = 4000;

interface Props {
  content: string;
  /** The page's headings with their section slugs, in order (get_doc's outline). */
  outline: OutlineEntry[];
  /** The page's readable link, e.g. doc://arch/overview, for each heading's own link. */
  uri: string;
  /** The section to scroll to: a heading slug, or a diagram block (`block=doc_x`, with `:node=api` to select in it). */
  section: string | undefined;
}

/**
 * A markdown page. Each heading gets the slug the server gives its section (`data-section`) and a
 * `#` link to `doc://key/slug#section`, so section links from agents (`get_doc`'s outline,
 * search_docs) land on the heading. The slugs come from the server's outline rather than being
 * recomputed here, so the two can't disagree; headings are paired with it by level and text
 * (`heading-anchors.ts`), since `marked` also renders headings the server doesn't count. A
 * `block=` section (a deep link into one of the page's diagrams, DOCS-20) scrolls to that embed and
 * has its diagram select the node it names.
 */
export function MarkdownPage({ content, outline, uri, section }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!ref.current) return;
    const rendered = renderedHeadings(ref.current);
    const entries = matchHeadings(rendered.map((r) => r.heading), outline);
    rendered.forEach(({ el: h }, i) => {
      const entry = entries[i];
      if (!entry || h.dataset.section === entry.slug) return;
      h.dataset.section = entry.slug;
      h.querySelector(":scope > .heading-anchor")?.remove();
      const link = `${uri}#${entry.slug}`;
      const a = Object.assign(document.createElement("a"), { className: "heading-anchor", href: linkHref(link) ?? "#", textContent: "#", title: link });
      a.setAttribute("data-link", link);
      a.setAttribute("aria-label", `Link to section ${entry.title}`);
      h.append(a);
    });
  }, [content, outline, uri]);

  const block = useMemo(() => parseBlockSection(section), [section]);

  // Scrolls to the section, and again as embedded images, videos and diagrams above it load and push
  // it down (or, for a block, as its diagram is drawn, for a few seconds), until the reader scrolls,
  // types, clicks or touches. Only
  // when the page or the section changes: a live reload after someone else's edit keeps the reader
  // where they are.
  useLayoutEffect(() => {
    const root = ref.current;
    const find = (): Element | null => {
      if (!root || !section) return null;
      if (!block) return root.querySelector(`[data-section="${CSS.escape(section)}"]`);
      return root.querySelector(`[data-block="${CSS.escape(block.block)}"]`) ?? root.querySelector(`[data-doc="${CSS.escape(block.block)}"]`);
    };
    const first = find();
    if (!root || (!first && !block)) {
      root?.closest(".doc-scroll")?.scrollTo({ top: 0 });
      return;
    }
    const where: ScrollIntoViewOptions = { block: block ? "center" : "start" };
    first?.scrollIntoView(where);
    const follow = () => find()?.scrollIntoView(where);
    // Sizes settle while the page and its diagrams lay out; a later change (a live reload, a saved
    // diagram edit) mustn't pull the reader back.
    const resized = new ResizeObserver(follow);
    resized.observe(root);
    const settled = setTimeout(() => resized.disconnect(), SETTLE_MS);
    const stop = () => {
      clearTimeout(settled);
      resized.disconnect();
      window.removeEventListener("pointerdown", stop, true);
      root.removeEventListener("load", follow, true);
      root.removeEventListener("loadedmetadata", follow, true);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("touchmove", stop);
    };
    root.addEventListener("load", follow, true);
    root.addEventListener("loadedmetadata", follow, true);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("keydown", stop);
    window.addEventListener("touchmove", stop, { passive: true });
    return stop;
  }, [section, uri]);

  return (
    <div ref={ref}>
      <EmbedFocus.Provider value={block}>
        <Markdown text={content} className="doc-md" />
      </EmbedFocus.Provider>
    </div>
  );
}

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { EmbedBoundary } from "../components/docs/EmbedBoundary";
import { MermaidDiagram } from "../components/docs/MermaidDiagram";
import { MERMAID_ATTR } from "../mermaid-blocks";

/** A drawn block: `el` belongs to the hook and moves into each new placeholder, so the diagram stays mounted when the html is replaced. */
interface Slot {
  key: string;
  el: HTMLDivElement;
  source: string;
}

function attach(host: HTMLElement, el: HTMLElement) {
  if (el.parentElement === host) return;
  for (const child of host.children) (child as HTMLElement).hidden = true;
  host.append(el);
}

/**
 * Draws the Mermaid diagrams a rendered markdown block holds (docs.md §10.5, D101): each
 * `<div data-mermaid>` placeholder (mermaid-markdown.ts) gets a `MermaidDiagram`, portalled into it.
 * Slots are kept by position, so editing a block's source redraws it in place (debounced, the last
 * drawing shown meanwhile). Nothing loads the library on a page without a block. A diagram that
 * throws falls back to its source.
 */
export function useMermaidBlocks(container: RefObject<HTMLElement | null>, html: string): ReactNode {
  const slots = useRef<Slot[]>([]);
  const [shown, setShown] = useState<Slot[]>([]);

  useLayoutEffect(() => {
    const hosts = [...(container.current?.querySelectorAll<HTMLElement>(`div[${MERMAID_ATTR}]`) ?? [])];
    const next = hosts.map((host, i) => {
      const old = slots.current[i];
      const slot = { key: `mermaid-${i}`, el: old?.el ?? document.createElement("div"), source: host.getAttribute(MERMAID_ATTR)! };
      attach(host, slot.el);
      return slot;
    });
    const changed = next.length !== slots.current.length || next.some((s, i) => s.source !== slots.current[i]!.source);
    slots.current = next;
    if (changed) setShown(next);
  }, [container, html]);

  return shown.map((s) =>
    createPortal(
      <EmbedBoundary uri="" caption="" fallback={<pre className="mermaid-source"><code>{s.source}</code></pre>}>
        <MermaidDiagram source={s.source} variant="reading" />
      </EmbedBoundary>,
      s.el,
      s.key,
    ),
  );
}

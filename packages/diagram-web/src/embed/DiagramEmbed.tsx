import type { DiagramDocument } from "@scaffold/diagram-core";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { DiagramCanvas } from "../DiagramCanvas.js";
import type { DiagramSelection } from "../selection.js";
import { usePlacedDiagram } from "../usePlacedDiagram.js";
import { EMBED_MIN_HEIGHT, embedHeight } from "./embed-size.js";

export interface DiagramEmbedProps {
  /** The diagram as stored (unplaced nodes are placed on load). */
  doc: DiagramDocument;
  /** The diagram doc's title, shown under the canvas when there is no caption. */
  title: string;
  /** The embed's caption (`![caption](doc://...)`), shown in place of the title. */
  caption?: string;
  /** A `#node=`/`#edge=` the embed names: selected and centred. */
  focus?: DiagramSelection | null;
  /** Where "Open diagram" goes, given what is selected (to open the diagram on it), or null for no link. */
  openHref: (selection: DiagramSelection | null) => string | null;
  /** A plain click on "Open diagram"; call `preventDefault` to open it in the app rather than follow the href. */
  onOpen?: (selection: DiagramSelection | null, event: MouseEvent<HTMLAnchorElement>) => void;
  /** The app's own controls for the embed (full screen, edit), shown in the caption beside "Open diagram". */
  actions?: ReactNode;
  /** A fixed width, for rendering without a browser to measure the container (tests). */
  width?: number;
}

/**
 * A diagram shown inside a page (diagram.md §6, DIAG-8): the read-only canvas, as high as the
 * diagram needs at the page's width (`embedHeight`), fitted to the whole diagram rather than the
 * stored viewport, which belongs to the full view; or centred on the node a `#node=` names. Clicks
 * select (and "Open diagram" then opens on the selection); there is no inspector and no minimap.
 * The wheel scrolls the page, not the canvas, unless Ctrl or Cmd is held, so a page with a diagram
 * in it still scrolls; the controls zoom.
 */
export function DiagramEmbed({ doc, title, caption, focus = null, openHref, onOpen, actions, width: fixedWidth }: DiagramEmbedProps) {
  const unframed = useMemo(() => withoutViewport(doc), [doc]);
  const { placed, error } = usePlacedDiagram(unframed);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fixedWidth ?? 0);
  const [selection, setSelection] = useState<DiagramSelection | null>(focus);

  useEffect(() => {
    const el = stage.current;
    if (!el || fixedWidth !== undefined) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fixedWidth]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    // Caught on the way down, before React Flow's zoom sees it; not prevented, so the page scrolls.
    const onWheel = (e: WheelEvent) => !e.ctrlKey && !e.metaKey && e.stopPropagation();
    el.addEventListener("wheel", onWheel, { capture: true });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  const height = placed && width ? embedHeight(placed, width) : EMBED_MIN_HEIGHT;
  const missing = placed && focus && !exists(placed, focus) ? focus : null;
  const shown = placed && selection && exists(placed, selection) ? selection : null;
  const href = openHref(shown);
  return (
    <figure className="dg-embed">
      <div className="dg-embed-stage" ref={stage} style={{ height }} title="Ctrl + scroll to zoom">
        {error ? (
          <div className="dg-problem">{error}</div>
        ) : !placed || !width ? (
          <div className="dg-loading">Laying out…</div>
        ) : (
          <>
            {placed.nodes.length === 0 && <div className="dg-empty-diagram">This diagram is empty.</div>}
            {missing && <div className="dg-problem floating">This diagram has no {missing.kind} "{missing.id}".</div>}
            <DiagramCanvas doc={placed} selection={shown} onSelectionChange={setSelection} focus={focus} width={width} height={height} />
          </>
        )}
      </div>
      <figcaption className="dg-embed-caption">
        <span className="dg-embed-title">{caption || title}</span>
        {actions}
        {href && (
          <a className="dg-embed-open" href={href} onClick={(e) => onOpen?.(shown, e)}>
            Open diagram{shown && shown.kind !== "group" ? ` at ${shown.kind} "${shown.id}"` : ""}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

/** The diagram without its stored viewport, which is the full view's: an embed fits the whole diagram. */
function withoutViewport(doc: DiagramDocument): DiagramDocument {
  if (!doc.layout.viewport) return doc;
  const { viewport: _, ...layout } = doc.layout;
  return { ...doc, layout };
}

function exists(doc: DiagramDocument, sel: DiagramSelection): boolean {
  const list = sel.kind === "node" ? doc.nodes : sel.kind === "edge" ? doc.edges : doc.groups;
  return list.some((x) => x.id === sel.id);
}

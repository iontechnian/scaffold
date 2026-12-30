import { DiagramEmbed, fragmentOfSelection, selectionOfFragment, type DiagramDocument, type DiagramSelection } from "@scaffold/diagram-web";
import { useMemo, useState, type MouseEvent } from "react";
import type { DocPage } from "../../api";
import { embedTarget } from "../../doc-embeds";
import { followLink, linkHref } from "../../links";
import { DiagramOverlay } from "./DiagramOverlay";

interface Props {
  /** The link as embedded, e.g. `doc://arch/system-overview#node=api`. */
  uri: string;
  caption: string;
  /** The diagram doc, read by `useDocEmbeds`. */
  page: DocPage;
  /** A `node=`/`edge=` to select instead of the link's own: a deep link into the page's diagram (DOCS-20). */
  focusFragment?: string | null;
}

/** The diagram doc's link, at a selection (`#node=api`) when there is one. */
const linkTo = (page: DocPage, sel: DiagramSelection | null) => {
  const fragment = fragmentOfSelection(sel);
  return fragment ? `${page.uri}#${fragment}` : page.uri;
};

/**
 * A diagram embedded in markdown (DIAG-8): diagram-web's `DiagramEmbed`, with "Full screen" (the
 * viewer and inspector over the window). A standalone diagram also has "Open diagram", opening it
 * in Docs through the app's link table; a diagram a page owns (docs.md §10.4) is part of its page
 * instead, so it has "Edit diagram", the editor over the page (DOCS-20), and shows what was saved
 * there at once. Loaded lazily with React Flow. Clicks stay inside it, so a click on the canvas
 * doesn't also open the editor of a task description it is part of.
 */
export default function EmbeddedDiagram({ uri, caption, page, focusFragment }: Props) {
  const fragment = focusFragment ?? embedTarget(uri)?.fragment;
  const focus = useMemo(() => selectionOfFragment(fragment), [fragment]);
  const [saved, setSaved] = useState<{ document: DiagramDocument; version: number } | null>(null);
  const [overlay, setOverlay] = useState<"view" | "edit" | null>(null);
  const current = saved && saved.version > page.version ? saved : { document: page.document as DiagramDocument, version: page.version };
  const document = useMemo(() => current.document, [current.version, page]);
  const owned = !!page.owner;
  const open = (sel: DiagramSelection | null, e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (followLink(linkTo(page, sel))) e.preventDefault();
  };
  const actions = (
    <>
      <button type="button" className="dg-embed-action" onClick={() => setOverlay("view")}>
        Full screen
      </button>
      {owned && (
        <button type="button" className="dg-embed-action" onClick={() => setOverlay("edit")}>
          Edit diagram
        </button>
      )}
    </>
  );
  return (
    <div onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <DiagramEmbed
        key={current.version}
        doc={document}
        title={page.title}
        caption={caption}
        focus={focus}
        openHref={(sel) => (owned ? null : linkHref(linkTo(page, sel)))}
        onOpen={open}
        actions={actions}
      />
      {overlay && (
        <DiagramOverlay
          diagram={{ id: page.id, title: page.title, ...current }}
          editing={overlay === "edit"}
          editable={owned}
          section={fragment}
          onClose={(stored) => {
            if (stored) setSaved(stored);
            setOverlay(null);
          }}
        />
      )}
    </div>
  );
}

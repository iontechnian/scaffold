import { DiagramEmbed, fragmentOfSelection, selectionOfFragment, type DiagramDocument, type DiagramSelection } from "@scaffold/diagram-web";
import { useMemo, type MouseEvent } from "react";
import type { DocPage } from "../../api";
import { embedTarget } from "../../doc-embeds";
import { followLink, linkHref } from "../../links";

interface Props {
  /** The link as embedded, e.g. `doc://arch/system-overview#node=api`. */
  uri: string;
  caption: string;
  /** The diagram doc, read by `useDocEmbeds`. */
  page: DocPage;
}

/** The diagram doc's link, at a selection (`#node=api`) when there is one. */
const linkTo = (page: DocPage, sel: DiagramSelection | null) => {
  const fragment = fragmentOfSelection(sel);
  return fragment ? `${page.uri}#${fragment}` : page.uri;
};

/**
 * A diagram embedded in markdown (DIAG-8): diagram-web's `DiagramEmbed`, opening the diagram in
 * Docs through the app's link table. Loaded lazily with React Flow. Clicks stay inside it, so a
 * click on the canvas doesn't also open the editor of a task description it is part of.
 */
export default function EmbeddedDiagram({ uri, caption, page }: Props) {
  const focus = useMemo(() => selectionOfFragment(embedTarget(uri)?.fragment), [uri]);
  const document = useMemo(() => page.document as DiagramDocument, [page]);
  const open = (sel: DiagramSelection | null, e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (followLink(linkTo(page, sel))) e.preventDefault();
  };
  return (
    <div onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <DiagramEmbed doc={document} title={page.title} caption={caption} focus={focus} openHref={(sel) => linkHref(linkTo(page, sel))} onOpen={open} />
    </div>
  );
}

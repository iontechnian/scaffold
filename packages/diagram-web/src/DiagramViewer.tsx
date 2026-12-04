import type { DiagramDocument } from "@scaffold/diagram-core";
import { DiagramCanvas } from "./DiagramCanvas.js";
import type { DiagramEnv } from "./env.js";
import { Inspector } from "./inspector/Inspector.js";
import { selectionExists as exists, type DiagramSelection } from "./selection.js";
import { useDeepLinkSelection } from "./useDeepLinkSelection.js";
import { usePlacedDiagram } from "./usePlacedDiagram.js";

export interface DiagramViewerProps {
  /** The diagram as stored (unplaced nodes are placed on load). */
  doc: DiagramDocument;
  env: DiagramEnv;
  /**
   * What the address names, e.g. from a `#node=` deep link: selected and centred when it changes.
   * When it goes away (the address no longer names a part), the selection is cleared, so the address
   * always deep-links to what is selected.
   */
  focus?: DiagramSelection | null;
  /** Changes on each navigation, so following a link to the part already focused centres it again. */
  focusSeq?: number;
  /** Called when the person selects something (or nothing), e.g. to keep the URL a deep link to it. */
  onSelect?: (sel: DiagramSelection | null) => void;
}

/** A diagram to look at: the canvas, with the inspector beside it while something is selected. */
export function DiagramViewer({ doc, env, focus = null, focusSeq = 0, onSelect }: DiagramViewerProps) {
  const { placed, error } = usePlacedDiagram(doc);
  const { selection, select, selectAndCentre, centre } = useDeepLinkSelection(focus, focusSeq, onSelect);

  if (error) return <div className="dg-problem">{error}</div>;
  if (!placed) return <div className="dg-loading">Laying out…</div>;
  const missing = focus && !exists(placed, focus) ? focus : null;
  const shown = selection && exists(placed, selection) ? selection : null;
  return (
    <div className="dg-viewer">
      <div className="dg-stage">
        {placed.nodes.length === 0 && <div className="dg-empty-diagram">This diagram is empty.</div>}
        {missing && <div className="dg-problem floating">This diagram has no {missing.kind} "{missing.id}".</div>}
        <DiagramCanvas doc={placed} selection={shown} onSelectionChange={select} focus={centre.target} focusSeq={centre.seq} />
      </div>
      {shown && <Inspector doc={placed} selection={shown} env={env} onSelect={selectAndCentre} onClose={() => select(null)} />}
    </div>
  );
}

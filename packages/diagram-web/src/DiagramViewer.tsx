import type { DiagramDocument } from "@scaffold/diagram-core";
import { useEffect, useRef, useState } from "react";
import { DiagramCanvas } from "./DiagramCanvas.js";
import type { DiagramEnv } from "./env.js";
import { Inspector } from "./inspector/Inspector.js";
import { sameSelection, type DiagramSelection } from "./selection.js";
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
  const [selection, setSelection] = useState<DiagramSelection | null>(focus);
  // What the view centres on, numbered so the same thing can be centred again. A click on the canvas
  // selects without moving the view; a deep link, or a node named in the inspector, also centres it.
  const [centre, setCentre] = useState<{ target: DiagramSelection | null; seq: number }>({ target: focus, seq: 0 });
  const centreOn = (target: DiagramSelection) => setCentre((c) => ({ target, seq: c.seq + 1 }));
  const lastFocus = useRef<{ focus: DiagramSelection | null; seq: number }>({ focus, seq: focusSeq });
  useEffect(() => {
    const last = lastFocus.current;
    lastFocus.current = { focus, seq: focusSeq };
    if (!focus) {
      // The address stopped naming what is selected (Back, the doc opened from the tree): clear it.
      // Only what the address named: selecting a group on the canvas empties the address too (groups
      // have no fragment), and that group stays selected.
      if (last.focus && sameSelection(last.focus, selection)) setSelection(null);
      return;
    }
    // A click on the canvas selects and then names the part in the address: nothing to move then.
    if (!sameSelection(focus, selection)) setSelection(focus);
    else if (focusSeq === last.seq) return;
    centreOn(focus);
  }, [focus?.kind, focus?.id, focusSeq]);
  const select = (sel: DiagramSelection | null) => {
    if (sameSelection(sel, selection)) return;
    setSelection(sel);
    onSelect?.(sel);
  };
  const selectAndCentre = (sel: DiagramSelection) => {
    select(sel);
    centreOn(sel);
  };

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

function exists(doc: DiagramDocument, sel: DiagramSelection): boolean {
  const list = sel.kind === "node" ? doc.nodes : sel.kind === "edge" ? doc.edges : doc.groups;
  return list.some((x) => x.id === sel.id);
}

import { useEffect, useRef, useState } from "react";
import { sameSelection, type DiagramSelection } from "./selection.js";

/**
 * What is selected, kept in step with what the address names (D54 (6)), for the viewer and the
 * editor alike: a deep link (`focus`) selects and centres its part, and centres it again when the
 * same link is followed again (`focusSeq` changes); when the address stops naming the selected part
 * (Back, the doc opened from the tree), the selection is cleared. `select` is a click on the canvas:
 * it selects without moving the view and tells the app (`onSelect`), which keeps the address a deep
 * link to it; `selectAndCentre` also centres it (a node named in the inspector).
 */
export function useDeepLinkSelection(focus: DiagramSelection | null, focusSeq: number, onSelect?: (sel: DiagramSelection | null) => void) {
  const [selection, setSelection] = useState<DiagramSelection | null>(focus);
  // What the view centres on, numbered so the same thing can be centred again.
  const [centre, setCentre] = useState<{ target: DiagramSelection | null; seq: number }>({ target: focus, seq: 0 });
  const centreOn = (target: DiagramSelection) => setCentre((c) => ({ target, seq: c.seq + 1 }));
  const lastFocus = useRef<{ focus: DiagramSelection | null; seq: number }>({ focus, seq: focusSeq });
  useEffect(() => {
    const last = lastFocus.current;
    lastFocus.current = { focus, seq: focusSeq };
    if (!focus) {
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
  return { selection, select, selectAndCentre, centre, centreOn };
}

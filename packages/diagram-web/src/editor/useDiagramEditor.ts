import type { DiagramOp } from "@scaffold/diagram-core";
import { useEffect, useRef, useState } from "react";
import type { DiagramSaver } from "../env.js";
import { EditorSession } from "./editor-session.js";
import * as S from "./editor-state.js";

export { SAVE_DELAY_MS } from "./editor-session.js";

/** What the editor offers the canvas, the toolbar and the inspector. */
export interface DiagramEditing {
  state: S.EditorState;
  /** Applies ops locally (one undo step) and schedules a save. */
  edit(ops: readonly DiagramOp[]): void;
  undo(): void;
  redo(): void;
  /** After a conflict or a refused save: drop the local changes and take the latest diagram. */
  discard(): void;
  /** After a refused save: send the unsaved ops again. */
  retry(): void;
  /** Sends what is waiting now; the stored diagram once everything is saved, or null (the state says why). */
  finish(): Promise<S.Stored | null>;
}

/**
 * The diagram editor's state and saving (diagram.md §6, Saving): an `EditorSession` (the op queue,
 * the save timer and its retries) bound to React. `latest` is the diagram as the app last read it (it
 * re-reads on its live tick), so other people's and agents' edits arrive on the next poll without
 * touching the person's unsaved work. While edits are unsaved, leaving the page asks first; when the
 * editor goes away, what is waiting is sent, and a failure goes to `saver.onUnsaved`.
 */
export function useDiagramEditor(latest: S.Stored, saver: DiagramSaver): DiagramEditing {
  const session = useRef<EditorSession | null>(null);
  session.current ??= new EditorSession(latest, saver);
  const s = session.current;
  s.saver = saver;
  const [state, setState] = useState(() => s.current);
  s.onChange = setState;

  // A newer version from the app's poll: rebase the unsaved ops onto it.
  useEffect(() => s.remote(latest), [latest.version]);

  useEffect(() => {
    s.open();
    const leaving = (e: BeforeUnloadEvent) => {
      if (S.unsaved(s.current)) e.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      s.close();
    };
  }, []);

  return {
    state,
    edit: (ops) => s.edit(ops),
    undo: () => s.undo(),
    redo: () => s.redo(),
    discard: () => void s.discard(),
    retry: () => s.retry(),
    finish: () => s.finish(),
  };
}

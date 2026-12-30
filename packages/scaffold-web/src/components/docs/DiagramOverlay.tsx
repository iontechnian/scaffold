import type { DiagramDocument, DiagramEditorHandle } from "@scaffold/diagram-web";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AuthRequired } from "../../api";
import DiagramDoc from "./DiagramDoc";

/** The diagram as the overlay last saw it stored. */
export interface ShownDiagram {
  id: string;
  title: string;
  document: DiagramDocument;
  version: number;
}

type Saved = { document: DiagramDocument; version: number };

interface Props {
  diagram: ShownDiagram;
  /** Open in the editor (an owned diagram's "Edit diagram") rather than the viewer. */
  editing: boolean;
  /** Whether Edit is offered from the viewer (a diagram the page owns). */
  editable: boolean;
  /** A `node=`/`edge=` selection to start on. */
  section?: string | null;
  /** Closed; with the diagram as stored when edits were saved, so the page shows them at once. */
  onClose: (saved: Saved | null) => void;
}

/** A 401 from inside the overlay, rethrown unhandled for App's sign-in screen (as useDocEmbeds does). */
const authRequired = () => void Promise.reject(new AuthRequired("Sign in again to continue."));

/**
 * A page's diagram over the whole window (docs.md §10.5, DOCS-20): the full viewer with its
 * inspector ("Full screen"), or the diagram editor ("Edit diagram"), which saves through the same
 * ops route as the diagram's own view; closing returns to the page where it was. Closing while
 * editing waits for the last save and asks before leaving edits that couldn't be saved. Escape
 * closes the viewer; in the editor it belongs to the canvas (clearing the selection).
 */
export function DiagramOverlay({ diagram, editing: startEditing, editable, section: startSection, onClose }: Props) {
  const [editing, setEditing] = useState(startEditing);
  const [section, setSection] = useState<string | undefined>(startSection ?? undefined);
  const [closing, setClosing] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const editor = useRef<DiagramEditorHandle | null>(null);
  const shown = saved && saved.version > diagram.version ? saved : diagram;

  /**
   * Ends editing once every edit is stored: the diagram as stored then (or as last saved), or
   * undefined when the person chose to keep editing.
   */
  const finishEditing = async (): Promise<Saved | null | undefined> => {
    if (!editing || !editor.current) return saved;
    setClosing(true);
    const stored = await editor.current.finish().finally(() => setClosing(false));
    if (stored) {
      setSaved(stored);
      setEditing(false);
      return stored;
    }
    if (!window.confirm("Your last diagram changes aren't saved yet (the toolbar says why). Leave them anyway?")) return undefined;
    setEditing(false);
    return saved;
  };
  const close = async () => {
    const result = await finishEditing();
    if (result !== undefined) onClose(result);
  };
  const dialog = useRef<HTMLDivElement>(null);
  // Focus moves into the overlay, so its keys are its own: Escape here never reaches the page or a task drawer under it.
  useEffect(() => dialog.current?.focus(), []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    // In the editor, Escape belongs to the canvas (clearing the selection).
    if (e.key === "Escape" && !editing) {
      e.preventDefault();
      void close();
    }
  };

  return createPortal(
    // Its events stay here: a key or click in it isn't also the page editor's (Ctrl+S), a drawer's (Escape) or the embed's.
    <div className="diagram-overlay" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Diagram: ${diagram.title}`} onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      <header className="diagram-overlay-head">
        <h2>{diagram.title}</h2>
        {editable && (
          <button className={editing ? "btn primary" : "btn"} disabled={closing} onClick={() => (editing ? void finishEditing() : setEditing(true))}>
            {editing ? (closing ? "Saving…" : "Done") : "Edit"}
          </button>
        )}
        <button className="btn" disabled={closing} onClick={() => void close()} aria-label="Close the diagram">
          Close
        </button>
      </header>
      <div className="diagram-overlay-body">
        <DiagramDoc
          docId={diagram.id}
          version={shown.version}
          document={shown.document}
          editing={editing}
          section={section}
          onSection={setSection}
          onAuthRequired={authRequired}
          editorHandle={editor}
        />
      </div>
    </div>,
    document.body,
  );
}

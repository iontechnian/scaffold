import type { EditorState } from "../editor/editor-state.js";

interface Props {
  state: EditorState;
  /** Whether the selection holds nodes or groups (to group) and anything at all (to delete). */
  canGroup: boolean;
  canDelete: boolean;
  arranging: boolean;
  onAddNode(): void;
  onGroup(): void;
  onDelete(): void;
  onUndo(): void;
  onRedo(): void;
  onArrange(): void;
  onDiscard(): void;
  onRetry(): void;
}

/** The editor's toolbar: add, group, delete, undo and redo, Auto-arrange, and the save status. */
export function Toolbar(p: Props) {
  const { state } = p;
  const mod = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform) ? "⌘" : "Ctrl+";
  return (
    <div className="dg-toolbar" role="toolbar" aria-label="Diagram editing">
      <button onClick={p.onAddNode} title="Add a node (or double-click the canvas)">
        + Node
      </button>
      <button onClick={p.onGroup} disabled={!p.canGroup} title="Put the selected nodes in a new group">
        Group
      </button>
      <button onClick={p.onDelete} disabled={!p.canDelete} title="Delete the selection (Delete)">
        Delete
      </button>
      <span className="dg-toolbar-sep" />
      <button onClick={p.onUndo} disabled={!state.undo.length} title={`Undo (${mod}Z)`}>
        Undo
      </button>
      <button onClick={p.onRedo} disabled={!state.redo.length} title={`Redo (${mod}Shift+Z)`}>
        Redo
      </button>
      <span className="dg-toolbar-sep" />
      <button onClick={p.onArrange} disabled={p.arranging} title="Lay out the whole diagram again (undoable)">
        {p.arranging ? "Arranging…" : "Auto-arrange"}
      </button>
      <SaveStatus state={state} onDiscard={p.onDiscard} onRetry={p.onRetry} />
    </div>
  );
}

function SaveStatus({ state, onDiscard, onRetry }: { state: EditorState; onDiscard(): void; onRetry(): void }) {
  if (state.status === "conflict") {
    return (
      <span className="dg-save conflict" role="status">
        <span title={state.problem ?? undefined}>Conflict: {state.problem}</span>
        <button onClick={onDiscard}>Take the latest</button>
      </span>
    );
  }
  if (state.status === "failed") {
    // The server refused the save: nothing more is sent until the person tries again or gives up the edits.
    return (
      <span className="dg-save conflict" role="status">
        <span title={state.problem ?? undefined}>Not saved: {state.problem}</span>
        <button onClick={onRetry}>Try again</button>
        <button onClick={onDiscard} title="Drop the unsaved changes and show the diagram as it is stored">
          Take the latest
        </button>
      </span>
    );
  }
  const busy = state.inflight.length > 0 || state.pending.length > 0;
  return (
    <span className={`dg-save${state.problem ? " problem" : ""}`} role="status">
      {state.problem && <span className="dg-save-problem">{state.problem}</span>}
      <span>{state.inflight.length ? "Saving…" : busy ? (state.problem ? "Will try again" : "Saving…") : `Saved · v${state.server.version}`}</span>
    </span>
  );
}

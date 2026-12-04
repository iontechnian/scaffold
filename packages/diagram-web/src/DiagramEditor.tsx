import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { arrangeOps } from "./editor/arrange-ops.js";
import { canvasEditing } from "./editor/canvas-editing.js";
import { EditContext } from "./editor/edit-context.js";
import { addNodeOps, deleteOps, duplicateOps, groupOps } from "./editor/edit-ops.js";
import type { Stored } from "./editor/editor-state.js";
import { EditorCanvas, type Flow } from "./editor/EditorCanvas.js";
import { InlineLabel } from "./editor/InlineLabel.js";
import { applied, nudgeOps } from "./editor/move-ops.js";
import { useDiagramEditor } from "./editor/useDiagramEditor.js";
import { useEditorKeys } from "./editor/useEditorKeys.js";
import type { DiagramEnv, DiagramSaver } from "./env.js";
import { EditInspector } from "./inspector/edit/EditInspector.js";
import { selectionExists, selectionOf, type DiagramSelection } from "./selection.js";
import { Toolbar } from "./toolbar/Toolbar.js";
import { useDeepLinkSelection } from "./useDeepLinkSelection.js";
import { usePlacedDiagram } from "./usePlacedDiagram.js";

export interface DiagramEditorProps {
  /** The diagram as the app last read it; a newer version (another person's or an agent's edit) is merged in. */
  stored: Stored;
  env: DiagramEnv;
  saver: DiagramSaver;
  /** As for `DiagramViewer`: what the address names, and each navigation. */
  focus?: DiagramSelection | null;
  focusSeq?: number;
  onSelect?: (sel: DiagramSelection | null) => void;
  /** Filled with what the app's Done button calls: `finish`, which sends the unsaved edits first. */
  handle?: Ref<DiagramEditorHandle>;
}

export interface DiagramEditorHandle {
  /** Sends what is waiting; the stored diagram once every edit is saved, or null (the toolbar says why). */
  finish(): Promise<Stored | null>;
}

type Draft = { at: { x: number; y: number }; screen: { x: number; y: number } };

/**
 * A diagram being edited (diagram.md §6): the editing canvas, its toolbar and an inspector with
 * forms. Every change is a list of ops applied at once to the local document and saved in batches
 * (`useDiagramEditor`); undo and redo replay the inverse ops.
 */
export function DiagramEditor({ stored, env, saver, focus = null, focusSeq = 0, onSelect, handle }: DiagramEditorProps) {
  const editor = useDiagramEditor(stored, saver);
  useImperativeHandle(handle, () => ({ finish: editor.finish }), []);
  const { placed, error } = usePlacedDiagram(editor.state.local);
  const { selection, select, selectAndCentre, centre } = useDeepLinkSelection(focus, focusSeq, onSelect);
  const [multi, setMulti] = useState<string[]>([]);
  const [labelEditing, setLabelEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [arranging, setArranging] = useState(false);
  const flow = useRef<Flow | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // The current local document, with positions from the last placement for what has none yet.
  const doc: DiagramDocument = placed ?? editor.state.local;
  const current = useRef(doc);
  current.current = doc;

  const live = (ids: readonly string[]) => ids.filter((id) => selectionOf(doc, id));
  const selected = live(multi.length > 1 ? multi : selection ? [selection.id] : []);
  const setSelected = (ids: string[], within: DiagramDocument = doc) => {
    setMulti((was) => (ids.length > 1 ? (was.join("\n") === ids.join("\n") ? was : ids) : was.length ? [] : was));
    select(ids.length === 1 ? selectionOf(within, ids[0]!) : null);
  };
  const run = (ops: DiagramOp[], then?: string[]) => {
    if (!ops.length) return;
    editor.edit(ops);
    // What to select is in the document after the ops (a node just added, say).
    if (then) setSelected(then, applied(doc, ops));
  };

  const editing = canvasEditing(doc, labelEditing, setLabelEditing, run, () => flow.current);

  const addAtCentre = () => {
    const box = root.current?.querySelector(".dg-editor-canvas")?.getBoundingClientRect();
    if (!box || !flow.current) return;
    const screen = { x: box.width / 2, y: box.height / 2 };
    setDraft({ at: flow.current.screenToFlowPosition({ x: box.left + screen.x, y: box.top + screen.y }), screen });
  };
  const group = () => {
    const made = groupOps(doc, selected);
    if (made) run(made.ops, [made.id]);
  };
  const remove = () => run(deleteOps(doc, selected), []);
  const arrange = () => {
    setArranging(true);
    import("@scaffold/diagram-core/layout")
      .then((layout) => layout.autoLayout(doc))
      .then((arranged) => {
        // Against the document as it is now: the person may have edited while it was arranging.
        run(arrangeOps(current.current, arranged));
        // The arrangement starts at the origin, wherever the view was: show all of it.
        setTimeout(() => void flow.current?.fitView({ padding: 40, maxZoom: 1.25, duration: 300 }), 50);
      })
      .catch((e: unknown) => window.alert(`Auto-arrange failed: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setArranging(false));
  };
  useEditorKeys(root, {
    remove,
    nudge: (dx, dy) => run(nudgeOps(doc, selected, dx, dy)),
    duplicate: () => {
      const made = duplicateOps(doc, selected);
      run(made.ops, made.ids);
    },
    undo: editor.undo,
    redo: editor.redo,
    clear: () => setSelected([]),
  });

  if (error) return <div className="dg-problem">{error}</div>;
  const shown = selected.length === 1 ? selectionOf(doc, selected[0]!) : null;
  const missing = focus && !selectionExists(doc, focus) ? focus : null;
  const groupable = selected.some((id) => selectionOf(doc, id)?.kind !== "edge");
  return (
    <div className="dg-viewer editing" ref={root}>
      <div className="dg-stage">
        <Toolbar state={editor.state} canGroup={groupable} canDelete={selected.length > 0} arranging={arranging} onAddNode={addAtCentre} onGroup={group} onDelete={remove} onUndo={editor.undo} onRedo={editor.redo} onArrange={arrange} onDiscard={editor.discard} onRetry={editor.retry} />
        {doc.nodes.length === 0 && !draft && <div className="dg-empty-diagram editing">Double-click the canvas to add a node.</div>}
        {missing && <div className="dg-problem floating">This diagram has no {missing.kind} "{missing.id}".</div>}
        <EditContext.Provider value={editing}>
          <EditorCanvas
            doc={doc}
            selected={selected}
            onSelected={setSelected}
            onOps={run}
            onAddAt={(at, screen) => setDraft({ at, screen })}
            onDoubleClickItem={setLabelEditing}
            onFlow={(f) => (flow.current = f)}
            focus={centre.target}
            focusSeq={centre.seq}
          />
        </EditContext.Provider>
        {draft && (
          <div className="dg-draft" style={{ left: draft.screen.x, top: draft.screen.y }}>
            <InlineLabel
              value=""
              placeholder="Name the new node"
              onDone={(label) => {
                setDraft(null);
                if (!label?.trim()) return;
                const made = addNodeOps(doc, draft.at, label.trim());
                run(made.ops, [made.id]);
              }}
            />
          </div>
        )}
      </div>
      {shown && <EditInspector doc={doc} env={env} selection={shown} edit={run} onSelect={selectAndCentre} onClose={() => setSelected([])} />}
    </div>
  );
}

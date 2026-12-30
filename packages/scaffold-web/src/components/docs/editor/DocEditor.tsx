import { useDeferredValue, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { api, ApiError, AuthRequired, type DocPage } from "../../../api";
import { ownedDiagrams } from "../../../diagram-blocks";
import { useUploads } from "../../../hooks/useUploads";
import { Markdown } from "../../../util";
import { UploadList } from "../../UploadList";
import { UnusedDiagrams } from "../UnusedDiagrams";
import { blockInsertion } from "./block-insert";
import { ConflictPanel } from "./ConflictPanel";
import { dropDraft, isDirty, openDraft } from "./drafts";
import { EDITOR_MODES, type EditorHandle, type EditorMode } from "./editor-mode";
import { InsertDiagram } from "./InsertDiagram";
import { InsertTaskList } from "./InsertTaskList";
import { KeptText } from "./KeptText";
import { MarkdownInput } from "./MarkdownInput";
import { saveBlocker, saveDraft } from "./save-draft";

interface Props {
  /** The doc as last read (DocView rereads it on every live tick): where a new edit starts, and how someone else's save is noticed early. */
  latest: DocPage;
  /** Saved: the doc as the save left it. The editor closes itself (onClose) unless text was typed during the save. */
  onSaved: (doc: DocPage) => void;
  onClose: () => void;
  onAuthRequired: () => void;
}

/**
 * A markdown page's editor: title and one pane, switched between Live (markdown rendered in place,
 * its syntax only on the cursor's line), Source (the plain markdown) and Reading (the page as it
 * reads), DOCS-16, D98. Saves send the version the edit started from
 * (`expected_version`), so someone else's save in between is refused rather than overwritten; the
 * conflict panel then shows what they changed. Unsaved text and its uploads are kept per doc while
 * the app is open (drafts.ts); saving is in save-draft.ts.
 */
export function DocEditor({ latest, onSaved, onClose, onAuthRequired }: Props) {
  const [session] = useState(() => openDraft(latest));
  const { draft, saving } = useSyncExternalStore(session.subscribe, () => session.snapshot);
  const setDraft = session.update.bind(session);
  const [conflict, setConflict] = useState<{ latest: DocPage; refused: boolean } | null>(null);
  const [kept, setKept] = useState<{ title: string; content: string } | null>(null);
  const [mode, setMode] = useState<EditorMode>("live");
  const [error, setError] = useState<string | null>(null);
  const { uploads, busy, dismiss } = useUploads(session.uploads);
  const editor = useRef<EditorHandle | null>(null);
  const preview = useDeferredValue(draft.content);
  const dirty = isDirty(draft);
  const newer = latest.id === draft.base.id && latest.version > draft.base.version ? latest : null;

  // Nothing typed yet: someone else's newer version simply becomes the starting point.
  useEffect(() => {
    if (newer && !dirty && !busy && !saving) setDraft(() => ({ title: newer.title, content: newer.content ?? "", base: newer }));
  }, [newer, dirty, busy, saving]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const fail = (e: unknown) => (e instanceof AuthRequired ? onAuthRequired() : setError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error)?.message ?? e)));

  const blocker = saveBlocker(session, !!conflict?.refused);

  async function save() {
    if (saving) return;
    if (!dirty && !blocker) return close();
    setError(null);
    try {
      const r = await saveDraft(session, api, !!conflict?.refused);
      if (r.kind === "blocked") setError(r.reason);
      else if (r.kind === "conflict") setConflict({ latest: r.latest, refused: true });
      else if (r.kind === "unchanged") close();
      else {
        onSaved(r.doc);
        setConflict(null);
        if (r.closed) onClose();
      }
    } catch (e) {
      fail(e);
    }
  }

  function close() {
    if (dirty && !confirm("Discard your changes to this page?")) return;
    dropDraft(draft.base.id);
    onClose();
  }

  function loadTheirs(doc: DocPage) {
    if (isDirty(draft)) setKept({ title: draft.title, content: draft.content });
    setDraft(() => ({ title: doc.title, content: doc.content ?? "", base: doc }));
    setConflict(null);
  }

  /** A diagram's embed or a task list at the cursor; while the editor is still loading (or failed to), after the text. */
  function insertBlock(markdown: string) {
    if (editor.current) return editor.current.insertBlock(markdown);
    setDraft((d) => {
      const r = blockInsertion(d.content, d.content.length, markdown);
      return { ...d, content: d.content.slice(0, r.from) + r.insert + d.content.slice(r.to) };
    });
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  };

  return (
    <div className="doc-editor" onKeyDown={onKeyDown}>
      <header className="doc-editor-head">
        <input className="doc-editor-title" value={draft.title} onChange={(e) => {
            const title = e.target.value;
            setDraft((d) => ({ ...d, title }));
          }} aria-label="Page title" maxLength={300} />
        <div className="doc-editor-actions">
          <InsertDiagram pageId={draft.base.id} onCreated={insertBlock} onAuthRequired={onAuthRequired} />
          <InsertTaskList content={draft.content} onInsert={insertBlock} onAuthRequired={onAuthRequired} />
          <div className="segmented mode-switch" role="tablist" aria-label="Editor mode">
            {EDITOR_MODES.map((m) => (
              <button key={m.mode} role="tab" aria-selected={mode === m.mode} className={mode === m.mode ? "on" : ""} title={m.title} onClick={() => setMode(m.mode)}>
                {m.label}
              </button>
            ))}
          </div>
          <span className="muted small">{busy ? "Waiting for uploads…" : dirty ? "Unsaved changes" : "No changes"}</span>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!!blocker} title={blocker ?? "Save (Ctrl+S)"}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </header>
      {error && <div className="banner error">{error}</div>}
      {newer && !conflict && (
        <div className="banner warn">
          {newer.updated_by} saved a newer version of this page while you were editing.{" "}
          <button className="link" onClick={() => setConflict({ latest: newer, refused: false })}>
            See their changes
          </button>
        </div>
      )}
      {conflict && <ConflictPanel base={draft.base} latest={conflict.latest} refused={conflict.refused} onLoadTheirs={() => loadTheirs(conflict.latest)} onClose={() => setConflict(null)} />}
      {kept && <KeptText {...kept} onDismiss={() => setKept(null)} />}
      <UploadList uploads={uploads} onDismiss={dismiss} />
      <div className="doc-editor-write" hidden={mode === "reading"}>
        <MarkdownInput session={session} mode={mode === "source" ? "source" : "live"} onAuthRequired={onAuthRequired} handle={editor} />
      </div>
      {mode === "reading" && (
        <div className="doc-editor-reading" aria-label="Reading view">
          {preview.trim() ? <Markdown text={preview} className="doc-md" /> : <p className="muted">Nothing to read yet.</p>}
        </div>
      )}
      <UnusedDiagrams diagrams={ownedDiagrams(latest)} content={draft.content} onInsert={insertBlock} onAuthRequired={onAuthRequired} />
    </div>
  );
}

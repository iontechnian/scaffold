import { useDeferredValue, useEffect, useState, type KeyboardEvent } from "react";
import { api, ApiError, AuthRequired, type DocPage } from "../../../api";
import { useUploads } from "../../../hooks/useUploads";
import { Markdown } from "../../../util";
import { UploadList } from "../../UploadList";
import { ConflictPanel } from "./ConflictPanel";
import { dropDraft, isDirty, keepDraft, type Draft } from "./drafts";
import { KeptText } from "./KeptText";
import { MarkdownInput } from "./MarkdownInput";

interface Props {
  /** Where the edit starts: a kept draft, or the doc as just read. */
  initial: Draft;
  /** The doc as last read (DocView rereads it on every live tick), to notice someone else's save early. */
  latest: DocPage;
  /** Saved: the doc as read back after the save. */
  onSaved: (doc: DocPage) => void;
  onClose: () => void;
  onAuthRequired: () => void;
}

/**
 * A markdown page's editor: title, a textarea and a live preview (side by side on wide screens, a
 * Write/Preview switch on narrow ones). Saves send the version the edit started from
 * (`expected_version`), so someone else's save in between is refused rather than overwritten; the
 * conflict panel then shows what they changed. Unsaved text is kept per doc while the app is open.
 */
export function DocEditor({ initial, latest, onSaved, onClose, onAuthRequired }: Props) {
  const [draft, setDraft] = useState(initial);
  const [conflict, setConflict] = useState<{ latest: DocPage; refused: boolean } | null>(null);
  const [kept, setKept] = useState<{ title: string; content: string } | null>(null);
  const [pane, setPane] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { uploads, busy, upload, dismiss } = useUploads();
  const preview = useDeferredValue(draft.content);
  const dirty = isDirty(draft);
  const newer = latest.id === draft.base.id && latest.version > draft.base.version ? latest : null;

  useEffect(() => keepDraft(draft), [draft]);
  // Nothing typed yet: someone else's newer version simply becomes the starting point.
  useEffect(() => {
    if (newer && !dirty && !busy) setDraft({ title: newer.title, content: newer.content ?? "", base: newer });
  }, [newer, dirty, busy]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const fail = (e: unknown) => (e instanceof AuthRequired ? onAuthRequired() : setError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error)?.message ?? e)));

  async function save() {
    if (saving || busy) return;
    const { base, title, content } = draft;
    if (!dirty) return close();
    setSaving(true);
    setError(null);
    try {
      const patch = { expected_version: base.version, ...(title !== base.title && { title: title.trim() }), ...(content !== (base.content ?? "") && { content }) };
      await api.updateDoc(base.id, patch);
      dropDraft(base.id);
      onSaved(await api.doc(base.id));
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONFLICT") await api.doc(base.id).then((now) => setConflict({ latest: now, refused: true }), fail);
      else fail(e);
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (dirty && !confirm("Discard your changes to this page?")) return;
    dropDraft(draft.base.id);
    onClose();
  }

  function loadTheirs(doc: DocPage) {
    if (isDirty(draft)) setKept({ title: draft.title, content: draft.content });
    setDraft({ title: doc.title, content: doc.content ?? "", base: doc });
    setConflict(null);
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
          <div className="segmented pane-switch" role="tablist">
            {(["write", "preview"] as const).map((p) => (
              <button key={p} role="tab" aria-selected={pane === p} className={pane === p ? "on" : ""} onClick={() => setPane(p)}>
                {p === "write" ? "Write" : "Preview"}
              </button>
            ))}
          </div>
          <span className="muted small">{busy ? "Waiting for uploads…" : dirty ? "Unsaved changes" : "No changes"}</span>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={saving || busy || !!conflict?.refused || !draft.title.trim()} title="Save (Ctrl+S)">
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
      <div className={`doc-editor-panes show-${pane}`}>
        <div className="doc-editor-write">
          <MarkdownInput value={draft.content} onChange={(update) => setDraft((d) => ({ ...d, content: update(d.content) }))} upload={upload} />
        </div>
        <div className="doc-editor-preview" aria-label="Preview">
          {preview.trim() ? <Markdown text={preview} className="doc-md" /> : <p className="muted">Nothing to preview yet.</p>}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { api } from "../../api";
import { failureMessage } from "../../api-failure";
import { Icon } from "../../util";
import type { DocRemoved, DocTarget } from "./doc-actions";
import { docNoun, findDoc, pageCount, type DocPlace } from "./doc-subtree";

interface Props {
  mode: "archive" | "delete";
  doc: DocTarget;
  onClose: () => void;
  /** After the archive or delete is saved; the dialog closes itself. */
  onDone: (removed: DocRemoved) => void;
  onAuthRequired: () => void;
}

/**
 * Asks before archiving a doc or deleting an archived one for good (DOCS-14), naming it and how many
 * docs under it go with it. It reads the collection's whole tree (archived docs included) for that
 * count, so a delete's count includes the archived docs it removes too.
 */
export function DocRemovalDialog({ mode, doc, onClose, onDone, onAuthRequired }: Props) {
  const [place, setPlace] = useState<DocPlace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.docTree(doc.collection, true).then(
      (t) => {
        if (!live) return;
        const found = findDoc(t.docs, doc.id);
        if (found) setPlace(found);
        else setError("This doc is no longer in its collection.");
      },
      (e) => live && setError(failureMessage(e, onAuthRequired)),
    );
    return () => {
      live = false;
    };
  }, [doc.collection, doc.id]);

  const noun = docNoun(doc.kind);
  // Archiving hides the subtree's live docs (archived ones are hidden already); deleting removes them all.
  const under = place ? (mode === "archive" ? place.descendants.filter((d) => !d.archived).length : place.descendants.length) : 0;
  const confirm = async () => {
    if (!place) return;
    setBusy(true);
    setError(null);
    try {
      const deleted = mode === "delete" ? await api.deleteDoc(doc.id, place.node.version) : undefined;
      if (mode === "archive") await api.updateDoc(doc.id, { archived: true, expected_version: place.node.version });
      onDone({ mode, collection: doc.collection, place, deleted });
      onClose();
    } catch (e) {
      setError(failureMessage(e, onAuthRequired));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form
        className="modal doc-removal"
        aria-label={mode === "archive" ? `Archive ${doc.title}` : `Delete ${doc.title}`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <header>
          <h2>{mode === "archive" ? `Archive "${doc.title}"?` : `Delete "${doc.title}" permanently?`}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        {!place && !error && <p className="muted">Counting the pages under it…</p>}
        {place && mode === "archive" && (
          <p className="settings-help">
            The {noun} {under ? <>and the <strong>{pageCount(under)}</strong> under it are</> : "is"} hidden from the tree; links to {under ? "them" : "it"} keep working. Show archived lists {under ? "them" : "it"} again, to restore.
          </p>
        )}
        {place && mode === "delete" && (
          <p className="settings-help">
            The {noun} {under ? <>and the <strong>{pageCount(under)}</strong> under it are</> : "is"} deleted for good. Links to {under ? "them" : "it"} in tasks and pages show as missing. This can't be undone.
          </p>
        )}
        {error && <div className="banner error">{error}</div>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className={mode === "delete" ? "btn primary danger" : "btn primary"} disabled={busy || !place}>
            {mode === "archive" ? (busy ? "Archiving…" : "Archive") : busy ? "Deleting…" : "Delete permanently"}
          </button>
        </footer>
      </form>
    </div>
  );
}

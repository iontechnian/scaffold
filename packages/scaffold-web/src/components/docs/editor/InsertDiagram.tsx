import { useState, type FormEvent } from "react";
import { api, ApiError, AuthRequired } from "../../../api";
import { useDropdown } from "../../../hooks/useDropdown";

interface Props {
  /** The page being edited, by id: it owns the new diagram. */
  pageId: string;
  /** The new diagram's embed, to put in the text at the cursor. */
  onCreated: (embed: string) => void;
  onAuthRequired: () => void;
}

/**
 * The page editor's Insert > Diagram (docs.md §10.5, DOCS-20): asks for a title, creates an empty
 * diagram the page owns (`POST /api/diagrams` with `page` and `embed: false`, so the page and its
 * version are untouched and the draft doesn't conflict), and hands back its embed, which the editor
 * puts in at the cursor; Save keeps it there. Its "Edit diagram" then opens the editor over the page.
 */
export function InsertDiagram({ pageId, onCreated, onAuthRequired }: Props) {
  const { ref, onKeyDown, run } = useDropdown();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await api.createPageDiagram(pageId, title.trim());
      setTitle("");
      run(() => onCreated(made.embed));
    } catch (err) {
      if (err instanceof AuthRequired) onAuthRequired();
      else setError(err instanceof ApiError && err.hint ? `${err.message} ${err.hint}` : String((err as Error)?.message ?? err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="dropdown insert-diagram" ref={ref} onKeyDown={onKeyDown} onToggle={(e) => e.currentTarget.open && e.currentTarget.querySelector("input")?.focus()}>
      <summary className="btn" title="Draw a new diagram for this page, at the cursor">
        Insert diagram
      </summary>
      <form className="menu insert-diagram-form" onSubmit={submit} aria-label="New diagram">
        <label className="small">
          Title
          <input value={title} maxLength={300} placeholder="e.g. Token flow" onChange={(e) => setTitle(e.target.value)} />
        </label>
        {error && <div className="banner error small">{error}</div>}
        <div className="insert-diagram-actions">
          <button type="button" className="btn" onClick={() => run(() => setError(null))}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!title.trim() || busy}>
            {busy ? "Creating…" : "Insert"}
          </button>
        </div>
      </form>
    </details>
  );
}

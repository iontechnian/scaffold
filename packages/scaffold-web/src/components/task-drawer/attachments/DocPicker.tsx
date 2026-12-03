import { useEffect, useState } from "react";
import { api, type DocSearchHit } from "../../../api";
import { Icon } from "../../../util";

interface Props {
  /** Links already attached (readable and stable forms), shown as such in the results. */
  attached: ReadonlySet<string>;
  onPick: (hit: DocSearchHit, note: string) => Promise<void>;
  onClose: () => void;
}

/** Finds a doc by words in its title or content (search_docs) and attaches it, with an optional note. */
export function DocPicker({ attached, onPick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [hits, setHits] = useState<DocSearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setError(null); // an error belongs to the query that caused it
    const q = query.trim();
    if (!q) return setHits(null);
    let live = true;
    const t = setTimeout(() => {
      api.searchDocs(q).then(
        (r) => live && (setHits(r.results), setError(null)),
        (e) => live && setError(e.hint ? `${e.message} ${e.hint}` : e.message),
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const pick = async (hit: DocSearchHit) => {
    setBusy(hit.id);
    try {
      await onPick(hit, note.trim());
      onClose();
    } catch (e: any) {
      setError(e.hint ? `${e.message} ${e.hint}` : e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="doc-picker"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // closes the picker, not the drawer
        onClose();
      }}
    >
      <div className="doc-picker-search">
        <Icon name="search" size={14} />
        <input autoFocus placeholder="Find a doc by title or text…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a doc" />
        <button className="icon-btn" title="Close" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <input className="doc-picker-note" placeholder="Note (optional): why it's attached" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      {error && <div className="banner error">{error}</div>}
      {hits && (
        <ul className="doc-picker-results">
          {hits.length === 0 && <li className="muted small">No doc matches.</li>}
          {hits.map((h) => {
            const done = attached.has(h.uri) || attached.has(h.stable_uri);
            return (
              <li key={h.id}>
                <button disabled={done || busy !== null} onClick={() => pick(h)}>
                  <Icon name="doc" size={14} />
                  <span className="truncate">{h.title}</span>
                  <code className="muted small">{h.uri}</code>
                  {done && <span className="muted small">attached</span>}
                  {busy === h.id && <span className="spinner" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

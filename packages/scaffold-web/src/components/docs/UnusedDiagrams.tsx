import { useState } from "react";
import { api, ApiError, AuthRequired } from "../../api";
import { docIdOf, embedMarkdown, isEmbedded, type OwnedDiagram } from "../../diagram-blocks";
import { Markdown } from "../../util";

interface Props {
  /** The page's own diagrams (`get_doc`'s `diagrams`). */
  diagrams: OwnedDiagram[];
  /** The text to check them against: the page as saved, or the editor's draft. */
  content: string;
  /** Puts a diagram's embed back in the text (the editor); without it, the page is read, not edited. */
  onInsert?: (embed: string) => void;
  onAuthRequired: () => void;
}

/**
 * "Unused diagrams" under a page (docs.md §10.4, DOCS-20): the diagrams it owns that its text no
 * longer embeds. Removing an embed loses nothing: the diagram stays the page's, drawn here, until
 * it is put back (Insert, in the editor) or deleted. Delete is offered once the saved page no longer
 * embeds it, as the server requires (an embed removed only in the draft is saved first).
 */
export function UnusedDiagrams({ diagrams, content, onInsert, onAuthRequired }: Props) {
  const [deleted, setDeleted] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unused = diagrams.filter((d) => !deleted.includes(d.stable_uri) && !isEmbedded(d, content));
  if (!unused.length) return null;

  const remove = async (d: OwnedDiagram) => {
    if (!window.confirm(`Delete the diagram "${d.title}" for good? It is no longer in the page's text.`)) return;
    setBusy(d.stable_uri);
    setError(null);
    try {
      await api.deleteDoc(docIdOf(d.stable_uri));
      setDeleted((was) => [...was, d.stable_uri]);
    } catch (e) {
      if (e instanceof AuthRequired) onAuthRequired();
      else setError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="unused-diagrams" aria-label="Unused diagrams">
      <h2>Unused diagrams</h2>
      <p className="muted small">
        {onInsert ? "This page's diagrams that its text no longer shows. Insert one to put it back at the cursor, or delete it." : "This page's diagrams that its text no longer shows. Edit the page to put one back."}
      </p>
      {error && <div className="banner error">{error}</div>}
      {unused.map((d) => (
        <div key={d.stable_uri} className="unused-diagram">
          <Markdown text={embedMarkdown(d.title, d.stable_uri)} className="doc-md" />
          <div className="unused-diagram-actions">
            {onInsert && (
              <button className="btn" onClick={() => onInsert(embedMarkdown(d.title, d.stable_uri))}>
                Insert
              </button>
            )}
            <button
              className="btn danger"
              disabled={busy === d.stable_uri || d.used}
              title={d.used ? "The saved page still embeds it: save the page first" : undefined}
              onClick={() => void remove(d)}
            >
              {busy === d.stable_uri ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

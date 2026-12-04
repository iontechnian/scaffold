import type { CollectionDTO } from "../../api";
import type { Route } from "../../route";
import { Icon } from "../../util";

/** All docs (Docs with nothing open): every collection, with what it is for. */
export function DocsHome({ collections, navigate }: { collections: CollectionDTO[] | null; navigate: (patch: Partial<Route>) => void }) {
  if (!collections) return <div className="muted doc-loading">Loading…</div>;
  if (!collections.length) {
    return (
      <div className="empty">
        <h2>No collections yet</h2>
        <p>A collection holds a tree of pages and files (architecture notes, runbooks, screenshots). Create one with New collection above, from a space's + in the sidebar, or let an agent create it.</p>
      </div>
    );
  }
  return (
    <article className="doc-view">
      <ul className="doc-cards">
        {collections.map((c) => (
          <li key={c.id}>
            <button className="doc-card tall" onClick={() => navigate({ view: "docs", collection: c.key, doc: undefined, section: undefined, asset: undefined })}>
              <span className="doc-card-title">
                <Icon name="book" size={16} />
                <span className="truncate">{c.name}</span>
                <code className="muted small">{c.uri}</code>
              </span>
              {c.description && <span className="muted small doc-card-desc">{c.description}</span>}
            </button>
          </li>
        ))}
      </ul>
    </article>
  );
}

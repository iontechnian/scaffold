import type { DocNode, DocTreeDTO } from "../../api";
import type { Route } from "../../route";
import { Icon, Markdown } from "../../util";

/** A collection's own page: its description and its top-level pages. */
export function CollectionHome({ tree, navigate }: { tree: DocTreeDTO | null; navigate: (patch: Partial<Route>) => void }) {
  if (!tree) return <div className="muted doc-loading">Loading…</div>;
  const open = (n: DocNode) => navigate({ view: "docs", collection: tree.collection.key, doc: n.slug, section: undefined, asset: undefined });
  return (
    <article className="doc-view">
      <header className="doc-head">
        <h1>{tree.collection.name}</h1>
        <div className="doc-meta muted small">
          <code title="Links to its pages start with this">{tree.collection.uri}</code>
        </div>
      </header>
      {tree.collection.description && <Markdown text={tree.collection.description} className="doc-md" />}
      {tree.docs.length ? (
        <ul className="doc-cards">
          {tree.docs.map((n) => (
            <li key={n.id}>
              <button className="doc-card" onClick={() => open(n)}>
                <Icon name={n.kind === "file" ? "image" : "doc"} size={16} />
                <span className="truncate">{n.title}</span>
                {n.archived && <span className="doc-archived small">archived</span>}
                {n.child_count > 0 && <span className="muted small">{n.child_count} inside</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No pages yet. Add one with the + next to the collection in the sidebar, or ask an agent to write one (create_doc).</p>
      )}
    </article>
  );
}

import { useState } from "react";
import { api, ApiError, AuthRequired, type CollectionDTO, type DocTreeDTO } from "../../api";
import type { Route } from "../../route";
import { Icon } from "../../util";
import { DocsDialogs, type DocsModal } from "./DocsDialogs";
import { DocTree } from "./DocTree";
import type { DocMove } from "./tree-drop";

interface Props {
  /** Docs' collections and the open collection's page tree, loaded by the workspace (null while loading). */
  collections: CollectionDTO[] | null;
  tree: DocTreeDTO | null;
  route: Route;
  navigate: (patch: Partial<Route>) => void;
  onChanged: () => void;
  onError: (message: string) => void;
  onAuthRequired: () => void;
}

/** The Docs section of the sidebar: collections, and the open collection's page tree with new page, new diagram and new collection actions. */
export function DocsNav({ collections, tree, route, navigate, onChanged, onError, onAuthRequired }: Props) {
  const [modal, setModal] = useState<DocsModal>(null);
  const open = (patch: Partial<Route>) => navigate({ view: "docs", collection: undefined, doc: undefined, section: undefined, asset: undefined, ...patch });

  const move = async (moves: DocMove[]) => {
    try {
      for (const m of moves) await api.updateDoc(m.id, { parent: m.parent, position: m.position });
    } catch (e) {
      if (e instanceof AuthRequired) return onAuthRequired();
      onError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error).message ?? e));
    }
    onChanged();
  };

  return (
    <>
      <div className="nav-heading">
        <span>Collections</span>
        <button className="icon-btn" title="New collection" aria-label="New collection" onClick={() => setModal({ kind: "collection" })}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      <nav className="nav collections">
        {collections?.length === 0 && <div className="muted small doc-tree-empty">No collections yet.</div>}
        {collections?.map((c) => {
          const selected = route.collection?.toLowerCase() === c.key;
          return (
            <div key={c.id} className="collection-group">
              <div className={`nav-item space ${selected && !route.doc ? "active" : ""}`}>
                <button className="space-link" onClick={() => open({ collection: c.key })} title={c.description ?? c.uri}>
                  <Icon name="book" size={14} />
                  <span className="truncate">{c.name}</span>
                </button>
                <span className="count">{c.key}</span>
                <button className="icon-btn reveal" title="New diagram" aria-label={`New diagram in ${c.name}`} onClick={() => setModal({ kind: "page", docKind: "diagram", collection: c.key })}>
                  <Icon name="diagram" size={13} />
                </button>
                <button className="icon-btn reveal" title="New page" aria-label={`New page in ${c.name}`} onClick={() => setModal({ kind: "page", collection: c.key })}>
                  <Icon name="plus" size={13} />
                </button>
              </div>
              {selected && tree && (
                <DocTree
                  tree={tree.docs}
                  active={route.doc}
                  onOpen={(n) => open({ collection: c.key, doc: n.slug })}
                  onNewChild={(n, docKind) => setModal({ kind: "page", docKind, collection: c.key, parent: { id: n.id, title: n.title } })}
                  onMove={move}
                />
              )}
            </div>
          );
        })}
      </nav>
      <DocsDialogs modal={modal} onClose={() => setModal(null)} navigate={navigate} onChanged={onChanged} />
    </>
  );
}

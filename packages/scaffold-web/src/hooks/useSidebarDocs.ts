import { useState } from "react";
import { api, ApiError, AuthRequired, type CollectionChanges, type CollectionDTO, type DocTreeDTO } from "../api";
import type { DocsModal } from "../components/docs/DocsDialogs";
import type { SidebarDocs } from "../components/sidebar/sidebar-docs";
import type { Route } from "../route";

interface Options {
  route: Route;
  tree: DocTreeDTO | null;
  navigate: (patch: Partial<Route>) => void;
  onChanged: () => void;
  onError: (message: string) => void;
  onAuthRequired: () => void;
}

/** Docs' part of the sidebar (SCAFF-6, before it the Docs section's `DocsNav`): opening collections and docs, the creation dialogs, moves in the doc tree, and moving, renaming and archiving collections (SCAFF-7). */
export function useSidebarDocs({ route, tree, navigate, onChanged, onError, onAuthRequired }: Options) {
  const [modal, setModal] = useState<DocsModal>(null);
  const open = (patch: Partial<Route>) => navigate({ view: "docs", collection: undefined, doc: undefined, section: undefined, asset: undefined, task: undefined, ...patch });
  const openKey = route.view === "docs" ? route.collection?.toLowerCase() : undefined;
  // A refusal shows the server's message with its hint (how to recover), in the workspace's banner.
  const fail = (e: unknown) => {
    if (e instanceof AuthRequired) return onAuthRequired();
    onError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error).message ?? e));
  };
  /** Resolves true once the change is saved and the sidebar reloads, false when it was refused. */
  const update = (c: CollectionDTO, changes: CollectionChanges) =>
    api.updateCollection(c.key, changes).then(
      () => (onChanged(), true),
      (e) => (fail(e), false),
    );
  const docs: SidebarDocs = {
    openKey,
    activeDoc: route.doc,
    showsItem: !!(route.doc || route.asset),
    tree,
    open: (c) => open({ collection: c.key }),
    openDoc: (c, n) => open({ collection: c.key, doc: n.slug }),
    newDoc: (c, docKind, parent) => setModal({ kind: "page", docKind, collection: c.key, parent }),
    newCollection: (space, folder) => setModal({ kind: "collection", space, folder }),
    move: async (moves) => {
      try {
        for (const m of moves) await api.updateDoc(m.id, { parent: m.parent, position: m.position });
      } catch (e) {
        fail(e);
      }
      onChanged();
    },
    moveCollection: (c, changes) => void update(c, changes),
    chooseSpace: (c) => setModal({ kind: "move-collection", collection: c }),
    renameCollection: (c) => setModal({ kind: "rename-collection", collection: c }),
    archiveCollection: (c) => {
      if (!confirm(`Archive the collection "${c.name}"? It disappears from the sidebar and All docs; its pages and links are kept, and All docs' Archived collections can restore it.`)) return;
      void update(c, { archived: true }).then((saved) => {
        if (saved && openKey === c.key) open({});
      });
    },
  };
  return { docs, modal, closeModal: () => setModal(null) };
}

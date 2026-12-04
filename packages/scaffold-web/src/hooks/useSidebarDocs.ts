import { useState } from "react";
import { api, ApiError, AuthRequired, type DocTreeDTO } from "../api";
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

/** Docs' part of the sidebar (SCAFF-6, before it the Docs section's `DocsNav`): opening collections and docs, the creation dialogs, and moves in the doc tree. */
export function useSidebarDocs({ route, tree, navigate, onChanged, onError, onAuthRequired }: Options) {
  const [modal, setModal] = useState<DocsModal>(null);
  const open = (patch: Partial<Route>) => navigate({ view: "docs", collection: undefined, doc: undefined, section: undefined, asset: undefined, task: undefined, ...patch });
  const docs: SidebarDocs = {
    openKey: route.view === "docs" ? route.collection?.toLowerCase() : undefined,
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
        if (e instanceof AuthRequired) return onAuthRequired();
        onError(e instanceof ApiError && e.hint ? `${e.message} ${e.hint}` : String((e as Error).message ?? e));
      }
      onChanged();
    },
  };
  return { docs, modal, closeModal: () => setModal(null) };
}

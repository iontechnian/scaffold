import { api } from "../../api";
import type { Route } from "../../route";
import { Modal } from "../Modal";
import { collectionKey } from "./collection-key";

/** Which Docs creation dialog is open: a new collection, or a new page (at the top level or under a parent doc id). */
export type DocsModal = null | { kind: "collection" } | { kind: "page"; collection: string; parent?: { id: string; title: string } };

interface Props {
  modal: DocsModal;
  onClose: () => void;
  navigate: (patch: Partial<Route>) => void;
  onChanged: () => void;
}

/** Docs' dialogs: new collection and new page. Each opens what it created. */
export function DocsDialogs({ modal, onClose, navigate, onChanged }: Props) {
  if (modal?.kind === "collection") {
    return (
      <Modal
        title="New collection"
        fields={[
          { name: "name", label: "Name", placeholder: "Architecture" },
          {
            name: "key",
            label: "Key (used in links: doc://key/page)",
            placeholder: "arch",
            note: (v) => {
              if (!v.key?.trim() && !v.name?.trim()) return null;
              const k = collectionKey(v.key, v.name);
              return "key" in k ? `Links will read doc://${k.key}/page.` : k.error;
            },
          },
          { name: "description", label: "Description", placeholder: "What belongs in this collection", multiline: true },
        ]}
        onClose={onClose}
        onSubmit={async (v) => {
          const k = collectionKey(v.key, v.name);
          if ("error" in k) throw new Error(k.error);
          const c = await api.createCollection({ key: k.key, name: v.name!.trim(), description: v.description?.trim() || undefined });
          onChanged();
          navigate({ view: "docs", collection: c.key, doc: undefined, section: undefined, asset: undefined });
        }}
      />
    );
  }
  if (modal?.kind === "page") {
    return (
      <Modal
        title={modal.parent ? `New page in ${modal.parent.title}` : "New page"}
        fields={[
          { name: "title", label: "Title", placeholder: "System overview" },
          { name: "content", label: "Content (markdown, optional)", placeholder: "# Overview", multiline: true },
        ]}
        onClose={onClose}
        onSubmit={async (v) => {
          const doc = await api.createDoc(modal.collection, { title: v.title!.trim(), content: v.content || undefined, parent: modal.parent?.id });
          onChanged();
          navigate({ view: "docs", collection: doc.collection, doc: doc.slug, section: undefined, asset: undefined });
        }}
      />
    );
  }
  return null;
}

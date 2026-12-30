import { api, type SpaceDTO } from "../../api";
import type { Route } from "../../route";
import { Modal } from "../Modal";
import { CollectionDialogs, type CollectionModal } from "./CollectionDialogs";
import { collectionKey } from "./collection-key";
import type { DocRemoved, DocTarget } from "./doc-actions";
import { DocRemovalDialog } from "./DocRemovalDialog";

/** What a new doc in the tree is: a markdown page, or a diagram (diagram.md §6). */
export type NewDocKind = "markdown" | "diagram";

/** Which Docs dialog is open: a new collection (in a space and folder, or neither), a new page or diagram (at the top level or under a parent doc id), renaming or moving a collection (SCAFF-7), or archiving or deleting a doc (DOCS-14). */
export type DocsModal =
  | null
  | { kind: "collection"; space?: string; folder?: { id: string; name: string } }
  | { kind: "page"; docKind?: NewDocKind; collection: string; parent?: { id: string; title: string } }
  | CollectionModal
  | { kind: "remove-doc"; mode: "archive" | "delete"; doc: DocTarget };

interface Props {
  modal: DocsModal;
  onClose: () => void;
  navigate: (patch: Partial<Route>) => void;
  onChanged: () => void;
  /** The listed spaces, where a collection can be moved. */
  spaces: SpaceDTO[];
  onAuthRequired: () => void;
  /** After a doc is archived or deleted: leaves it if it's open, drops its drafts, reloads. */
  onDocRemoved: (removed: DocRemoved) => void;
}

/** Docs' dialogs: new collection, new page and new diagram, each opening what it created; renaming and moving a collection; archiving and deleting a doc. */
export function DocsDialogs({ modal, onClose, navigate, onChanged, spaces, onAuthRequired, onDocRemoved }: Props) {
  if (modal?.kind === "remove-doc") return <DocRemovalDialog key={`${modal.mode}:${modal.doc.id}`} mode={modal.mode} doc={modal.doc} onClose={onClose} onDone={onDocRemoved} onAuthRequired={onAuthRequired} />;
  if (modal?.kind === "rename-collection" || modal?.kind === "move-collection") return <CollectionDialogs modal={modal} spaces={spaces} onClose={onClose} onChanged={onChanged} onAuthRequired={onAuthRequired} />;
  if (modal?.kind === "collection") {
    return (
      <Modal
        title={modal.space ? `New collection in ${modal.folder ? `${modal.space} / ${modal.folder.name}` : modal.space}` : "New collection"}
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
        onAuthRequired={onAuthRequired}
        onSubmit={async (v) => {
          const k = collectionKey(v.key, v.name);
          if ("error" in k) throw new Error(k.error);
          const c = await api.createCollection({ key: k.key, name: v.name!.trim(), description: v.description?.trim() || undefined, space: modal.space, folder: modal.folder?.id });
          onChanged();
          navigate({ view: "docs", collection: c.key, doc: undefined, section: undefined, asset: undefined });
        }}
      />
    );
  }
  if (modal?.kind === "page" && modal.docKind === "diagram") {
    return (
      <Modal
        title={modal.parent ? `New diagram in ${modal.parent.title}` : "New diagram"}
        fields={[{ name: "title", label: "Title", placeholder: "System overview" }]}
        onClose={onClose}
        onAuthRequired={onAuthRequired}
        onSubmit={async (v) => {
          // An empty diagram: the person builds it on the canvas (Edit), agents with edit_diagram.
          const doc = await api.createDoc(modal.collection, { title: v.title!.trim(), kind: "diagram", parent: modal.parent?.id });
          onChanged();
          navigate({ view: "docs", collection: doc.collection, doc: doc.slug, section: undefined, asset: undefined });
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
        onAuthRequired={onAuthRequired}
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

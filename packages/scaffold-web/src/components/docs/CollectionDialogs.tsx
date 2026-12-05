import { api, type CollectionDTO, type SpaceDTO } from "../../api";
import { Modal } from "../Modal";
import { MoveCollectionDialog } from "./MoveCollectionDialog";

/** The collection row menu's dialogs (SCAFF-7): rename it, or move it to another space. */
export type CollectionModal = { kind: "rename-collection"; collection: CollectionDTO } | { kind: "move-collection"; collection: CollectionDTO };

interface Props {
  modal: CollectionModal;
  spaces: SpaceDTO[];
  onClose: () => void;
  onChanged: () => void;
  onAuthRequired: () => void;
}

export function CollectionDialogs({ modal, spaces, onClose, onChanged, onAuthRequired }: Props) {
  const c = modal.collection;
  // Keyed by the collection, so another collection's dialog starts from its own first space.
  if (modal.kind === "move-collection") return <MoveCollectionDialog key={c.id} collection={c} spaces={spaces} onClose={onClose} onChanged={onChanged} onAuthRequired={onAuthRequired} />;
  return (
    <Modal
      title={`Rename collection ${c.key}`}
      fields={[{ name: "name", label: "Name (the key and its links stay the same)", placeholder: c.name }]}
      initial={{ name: c.name }}
      submitLabel="Rename"
      onAuthRequired={onAuthRequired}
      onClose={onClose}
      onSubmit={async (v) => {
        await api.updateCollection(c.key, { name: v.name!.trim() });
        onChanged();
      }}
    />
  );
}

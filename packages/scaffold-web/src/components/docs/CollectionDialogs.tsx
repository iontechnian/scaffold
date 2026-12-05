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
}

export function CollectionDialogs({ modal, spaces, onClose, onChanged }: Props) {
  const c = modal.collection;
  if (modal.kind === "move-collection") return <MoveCollectionDialog collection={c} spaces={spaces} onClose={onClose} onChanged={onChanged} />;
  return (
    <Modal
      title={`Rename collection ${c.key}`}
      fields={[{ name: "name", label: "Name (the key and its links stay the same)", placeholder: c.name }]}
      initial={{ name: c.name }}
      submitLabel="Rename"
      onClose={onClose}
      onSubmit={async (v) => {
        await api.updateCollection(c.key, { name: v.name!.trim() });
        onChanged();
      }}
    />
  );
}

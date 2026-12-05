import { api, type FolderDTO, type ViewDTO } from "../../api";
import type { Route } from "../../route";
import { Modal } from "../Modal";
import { DeleteViewDialog, RenameViewDialog, SaveViewDialog } from "../ViewDialogs";

/** Which saved-view dialog is open. */
export type ViewDialog = null | { kind: "save" } | { kind: "rename" | "delete"; view: ViewDTO };
/** Which creation modal is open. */
export type WorkspaceModal = null | { kind: "space" } | { kind: "list"; space: string; folder?: { id: string; name: string } } | { kind: "folder"; space: string } | { kind: "rename-folder"; folder: FolderDTO };

interface Props {
  viewDialog: ViewDialog;
  onCloseViewDialog: () => void;
  modal: WorkspaceModal;
  onCloseModal: () => void;
  /** The space key a new view is offered to be scoped to (when the route shows a space). */
  spaceKey: string | undefined;
  filterSummary: () => string;
  saveView: (name: string, scope: string | undefined) => Promise<void>;
  renameView: (view: ViewDTO, name: string) => Promise<void>;
  deleteView: (view: ViewDTO) => Promise<void>;
  navigate: (patch: Partial<Route>) => void;
  refresh: () => void;
  /** Called instead of showing an error when the session has expired, so the app asks for sign-in. */
  onAuthRequired: () => void;
}

/** The workspace's dialogs: save/rename/delete a saved view, and the new space, list and folder modals, and renaming a folder. */
export function WorkspaceDialogs({ viewDialog, onCloseViewDialog, modal, onCloseModal, spaceKey, filterSummary, saveView, renameView, deleteView, navigate, refresh, onAuthRequired }: Props) {
  return (
    <>
      {viewDialog?.kind === "save" && <SaveViewDialog spaceKey={spaceKey} summary={filterSummary()} onClose={onCloseViewDialog} onAuthRequired={onAuthRequired} onSave={saveView} />}
      {viewDialog?.kind === "rename" && <RenameViewDialog view={viewDialog.view} onClose={onCloseViewDialog} onAuthRequired={onAuthRequired} onRename={(name) => renameView(viewDialog.view, name)} />}
      {viewDialog?.kind === "delete" && <DeleteViewDialog view={viewDialog.view} onClose={onCloseViewDialog} onAuthRequired={onAuthRequired} onDelete={() => deleteView(viewDialog.view)} />}

      {modal?.kind === "space" && (
        <Modal
          title="New space"
          fields={[
            { name: "name", label: "Name", placeholder: "Website" },
            { name: "key", label: "Key (task prefix, optional)", placeholder: "WEB" },
            { name: "description", label: "Description", placeholder: "What this space is for", multiline: true },
          ]}
          onClose={onCloseModal}
          onAuthRequired={onAuthRequired}
          onSubmit={async (v) => {
            const s = await api.createSpace({ name: v.name!, key: v.key || undefined, description: v.description || undefined });
            refresh();
            navigate({ view: "space", space: s.key, list: undefined });
          }}
        />
      )}
      {modal?.kind === "list" && (
        <Modal
          title={`New list in ${modal.folder ? `${modal.space} / ${modal.folder.name}` : modal.space}`}
          fields={[{ name: "name", label: "Name", placeholder: "Sprint 1" }]}
          onClose={onCloseModal}
          onAuthRequired={onAuthRequired}
          onSubmit={async (v) => {
            const l = await api.createList({ space: modal.space, name: v.name!, folder: modal.folder?.id });
            refresh();
            navigate({ view: "space", space: modal.space, list: l.id });
          }}
        />
      )}
      {modal?.kind === "folder" && (
        <Modal
          title={`New folder in ${modal.space}`}
          fields={[
            { name: "name", label: "Name", placeholder: "Releases" },
            { name: "description", label: "Description", placeholder: "What the folder groups", multiline: true },
          ]}
          onClose={onCloseModal}
          onAuthRequired={onAuthRequired}
          onSubmit={async (v) => {
            await api.createFolder(modal.space, { name: v.name!, description: v.description || undefined });
            refresh();
          }}
        />
      )}
      {modal?.kind === "rename-folder" && (
        <Modal
          title={`Rename folder in ${modal.folder.space}`}
          fields={[{ name: "name", label: "Name", placeholder: modal.folder.name }]}
          initial={{ name: modal.folder.name }}
          submitLabel="Rename"
          onClose={onCloseModal}
          onAuthRequired={onAuthRequired}
          onSubmit={async (v) => {
            await api.updateFolder(modal.folder.space, modal.folder.id, { name: v.name! });
            refresh();
          }}
        />
      )}
    </>
  );
}

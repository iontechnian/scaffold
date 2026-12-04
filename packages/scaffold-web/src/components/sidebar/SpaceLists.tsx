import type { FolderDTO, ListDTO, SpaceDTO } from "../../api";
import type { FolderActions } from "./folder-actions";
import { FolderGroup } from "./FolderGroup";
import { ListRow } from "./ListRow";

interface Props {
  space: SpaceDTO;
  /** The list shown, when the route is on this space. */
  activeList: string | undefined;
  onOpenList: (listId: string) => void;
  onMoveList: (list: ListDTO, folderId: string | null) => void;
  onNewList: (folder: FolderDTO) => void;
  folderActions: FolderActions;
}

/** A space's lists in the sidebar: those directly in the space, then its folders with theirs (TASKER-15). */
export function SpaceLists({ space, activeList, onOpenList, onMoveList, onNewList, folderActions }: Props) {
  const folders = space.folders ?? [];
  return (
    <>
      {space.lists.map((l) => (
        <ListRow key={l.id} list={l} active={activeList === l.id} folders={folders} onOpen={() => onOpenList(l.id)} onMove={onMoveList} onSetMilestone={folderActions.setMilestone} />
      ))}
      {folders.map((f) => (
        <FolderGroup key={f.id} folder={f} folders={folders} activeList={activeList} onOpenList={onOpenList} onMove={onMoveList} onNewList={onNewList} actions={folderActions} />
      ))}
    </>
  );
}

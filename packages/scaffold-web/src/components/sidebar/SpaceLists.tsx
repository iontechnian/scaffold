import type { FolderDTO, ListDTO } from "../../api";
import type { SpaceTree, TreeLeaf } from "../../space-tree";
import { CollectionRow } from "./CollectionRow";
import type { FolderActions } from "./folder-actions";
import { FolderGroup } from "./FolderGroup";
import { ListRow } from "./ListRow";
import type { SidebarDocs } from "./sidebar-docs";

interface Props {
  /** The space's folders, lists and collections, in order (`spaceTree`). */
  tree: SpaceTree;
  /** The list shown, when the route is on this space. */
  activeList: string | undefined;
  onOpenList: (listId: string) => void;
  onMoveList: (list: ListDTO, folderId: string | null) => void;
  onNewList: (folder: FolderDTO) => void;
  onNewCollection: (folder: FolderDTO) => void;
  folderActions: FolderActions;
  docs: SidebarDocs;
}

/** A space's tree in the sidebar (SCAFF-6): its folders with their lists and collections, then the lists and collections directly in the space. */
export function SpaceLists({ tree, activeList, onOpenList, onMoveList, onNewList, onNewCollection, folderActions, docs }: Props) {
  const folders = tree.folders.map((f) => f.folder);
  const isActive = (leaf: TreeLeaf) => (leaf.kind === "list" ? leaf.list.id === activeList : leaf.collection.key === docs.openKey);
  const leaf = (inFolder: boolean) => (l: TreeLeaf) =>
    l.kind === "list" ? (
      <ListRow key={l.list.id} list={l.list} inFolder={inFolder} active={activeList === l.list.id} folders={folders} onOpen={() => onOpenList(l.list.id)} onMove={onMoveList} onSetMilestone={folderActions.setMilestone} />
    ) : (
      <CollectionRow key={l.collection.id} collection={l.collection} inFolder={inFolder} folders={folders} docs={docs} />
    );
  return (
    <>
      {tree.folders.map((f) => (
        <FolderGroup key={f.folder.id} entry={f} isActive={isActive} renderLeaf={leaf(true)} onNewList={onNewList} onNewCollection={onNewCollection} actions={folderActions} />
      ))}
      {tree.leaves.map(leaf(false))}
    </>
  );
}

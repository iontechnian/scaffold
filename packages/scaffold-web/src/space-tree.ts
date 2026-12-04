import type { CollectionDTO, FolderDTO, ListDTO, SpaceDTO } from "./api";

/** A list or a collection in a space's sidebar tree (SCAFF-6). */
export type TreeLeaf = { kind: "list"; list: ListDTO } | { kind: "collection"; collection: CollectionDTO };

/** A folder with its lists and collections. */
export interface TreeFolder {
  folder: FolderDTO;
  leaves: TreeLeaf[];
}

/** A space's sidebar tree: its folders first, then what sits directly in the space. */
export interface SpaceTree {
  folders: TreeFolder[];
  leaves: TreeLeaf[];
}

/** The key of the space a collection belongs to (`space://WEB` gives "WEB"), or null without one. */
export function collectionSpaceKey(c: CollectionDTO): string | null {
  const m = c.space && /^space:\/\/([^/#]+)$/i.exec(c.space);
  return m ? m[1]!.toUpperCase() : null;
}

/** The folder of `folders` a collection's `folder` link names (`folder://WEB/Releases` or `folder://fol_...`), if any. */
export function collectionFolder(c: CollectionDTO, folders: FolderDTO[]): FolderDTO | undefined {
  const target = c.folder && /^folder:\/\/(.+)$/i.exec(c.folder)?.[1];
  if (!target) return undefined;
  if (/^fol_[0-9a-z]+$/.test(target)) return folders.find((f) => f.id === target);
  const slash = target.indexOf("/");
  if (slash < 0) return undefined;
  const key = target.slice(0, slash).toUpperCase();
  const name = target.slice(slash + 1).toLowerCase();
  return folders.find((f) => f.space.toUpperCase() === key && f.name.toLowerCase() === name);
}

const byName = (a: CollectionDTO, b: CollectionDTO) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.key.localeCompare(b.key);

/** Lists in their own (position) order, then collections by name: the same order in every space and folder. */
function leaves(lists: ListDTO[], collections: CollectionDTO[]): TreeLeaf[] {
  return [...lists.map((list): TreeLeaf => ({ kind: "list", list })), ...[...collections].sort(byName).map((collection): TreeLeaf => ({ kind: "collection", collection }))];
}

/**
 * A space's tree from its overview entry and its collections: folders (in their order) with their lists
 * and collections, then the lists and collections directly in the space. A collection whose folder isn't
 * among the space's open folders sits at the space's root.
 */
export function spaceTree(space: SpaceDTO, collections: CollectionDTO[]): SpaceTree {
  const folders = space.folders ?? [];
  const inFolder = new Map<string, CollectionDTO[]>();
  const atRoot: CollectionDTO[] = [];
  for (const c of collections) {
    const f = collectionFolder(c, folders);
    if (f) inFolder.set(f.id, [...(inFolder.get(f.id) ?? []), c]);
    else atRoot.push(c);
  }
  return {
    folders: folders.map((folder) => ({ folder, leaves: leaves(folder.lists, inFolder.get(folder.id) ?? []) })),
    leaves: leaves(space.lists, atRoot),
  };
}

/**
 * Collections grouped by the space they belong to (by space key, upper case), and those that belong to
 * none of `spaces`: no space at all, or one that isn't listed (archived or deleted). Those go in the
 * sidebar's "No space" group, so every collection stays reachable.
 */
export function groupCollections(spaces: SpaceDTO[], collections: CollectionDTO[]): { bySpace: Map<string, CollectionDTO[]>; noSpace: CollectionDTO[] } {
  const known = new Set(spaces.map((s) => s.key.toUpperCase()));
  const bySpace = new Map<string, CollectionDTO[]>();
  const noSpace: CollectionDTO[] = [];
  for (const c of collections) {
    const key = collectionSpaceKey(c);
    if (key && known.has(key)) bySpace.set(key, [...(bySpace.get(key) ?? []), c]);
    else noSpace.push(c);
  }
  return { bySpace, noSpace: noSpace.sort(byName) };
}

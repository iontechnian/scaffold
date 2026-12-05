import type { CollectionChanges, CollectionDTO, FolderDTO, SpaceDTO } from "./api";
import { collectionFolder, collectionSpaceKey } from "./space-tree";

/** The moves a collection row's menu offers inside the collection's own space (SCAFF-7). */
export interface FolderMoves {
  /** The open folder it sits in, if any (offered as "Move out of"). */
  current: FolderDTO | undefined;
  /** The space's other open folders, to move it into. */
  into: FolderDTO[];
}

/** `folders` are the open folders of the collection's space (none for a collection in "No space"). */
export function folderMoves(c: CollectionDTO, folders: FolderDTO[]): FolderMoves {
  const current = collectionFolder(c, folders);
  return { current, into: folders.filter((f) => f.id !== current?.id) };
}

/** Into a folder of the same space (by id, so a name with `#` works too), or out of its folder with null. */
export const toFolder = (folder: FolderDTO | null): CollectionChanges => ({ folder: folder ? folder.id : null });

/**
 * To another space, at its root or in one of its folders. Changing the space without a folder takes the
 * collection out of its old folder on the server (decisions.md D59 (5)), so the space alone is enough.
 * `null` takes it out of every space, into "No space".
 */
export function toSpace(spaceKey: string | null, folderId?: string): CollectionChanges {
  if (spaceKey === null) return { space: null };
  return folderId ? { space: spaceKey, folder: folderId } : { space: spaceKey };
}

/** The spaces a collection can move to: every listed space except the one it is in. */
export function spaceTargets(c: CollectionDTO, spaces: SpaceDTO[]): SpaceDTO[] {
  const own = collectionSpaceKey(c);
  return spaces.filter((s) => s.key.toUpperCase() !== own);
}

/**
 * The Move dialog's starting choice (SCAFF-13): the first offered space, at its root. The dialog keeps it
 * as its own state, so a refresh that adds or reorders spaces doesn't change the space it shows.
 */
export function initialChoice(targets: SpaceDTO[]): { spaceKey: string; folderId: string } {
  return { spaceKey: targets[0]?.key ?? "", folderId: "" };
}

/**
 * The Move dialog's choice, kept to what it offers (SCAFF-13): the chosen space while it is still a
 * target, else the first target (or "" when there is none), and the chosen folder only while it is in
 * that space.
 */
export function offeredChoice(targets: SpaceDTO[], spaceKey: string, folderId: string): { spaceKey: string; folderId: string } {
  const space = targets.find((s) => s.key === spaceKey) ?? targets[0];
  if (!space) return { spaceKey: "", folderId: "" };
  const folder = space.key === spaceKey && space.folders?.some((f) => f.id === folderId) ? folderId : "";
  return { spaceKey: space.key, folderId: folder };
}

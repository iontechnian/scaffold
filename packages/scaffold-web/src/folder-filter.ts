// The folder filter (TASKER-45): the UI keeps a folder's id, saved views store its name.
import type { FolderDTO, SpaceDTO } from "./api";

/** One of the space's (non-archived) folders by id, name or "KEY/name", ignoring case, as saved views and query_tasks take it. */
export function findFolder(space: SpaceDTO | undefined, ref: string | undefined): FolderDTO | undefined {
  let r = ref?.trim();
  if (!space || !r) return undefined;
  const slash = r.indexOf("/");
  if (slash > 0 && r.slice(0, slash).trim().toLowerCase() === space.key.toLowerCase()) r = r.slice(slash + 1).trim();
  const name = r.toLowerCase();
  return space.folders?.find((f) => f.id === r || f.name.toLowerCase() === name);
}

/**
 * The folder the current screen filters on: only on a space board with no list open (a list is
 * already narrower), and only when that space has the folder, so a folder chosen in one space
 * isn't sent along with another space's board.
 */
export function activeFolder(space: SpaceDTO | undefined, listOpen: boolean, folder: string | undefined): FolderDTO | undefined {
  return listOpen ? undefined : findFolder(space, folder);
}

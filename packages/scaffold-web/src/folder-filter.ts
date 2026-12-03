// The folder filter (TASKER-45): the UI keeps a folder's id, saved views store its name.
import type { FolderDTO, Overview, SpaceDTO } from "./api";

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

/**
 * The space that holds a folder named without one, as an instance-wide view may store it: the
 * space a "KEY/" prefix names, else the space with that folder id, else the one space with a
 * folder of that name (none when several have one, as query_tasks then asks for a space too).
 */
export function folderSpace(overview: Overview | null, ref: string | undefined): SpaceDTO | undefined {
  const r = ref?.trim();
  if (!overview || !r) return undefined;
  const slash = r.indexOf("/");
  const key = slash > 0 ? r.slice(0, slash).trim().toLowerCase() : undefined;
  const prefixed = key ? overview.spaces.find((s) => s.key.toLowerCase() === key) : undefined;
  if (prefixed && findFolder(prefixed, r)) return prefixed;
  const byId = overview.spaces.find((s) => s.folders?.some((f) => f.id === r));
  if (byId) return byId;
  const named = overview.spaces.filter((s) => findFolder(s, r));
  // A prefixed folder that's gone (archived, renamed) still opens its space, which then says so.
  return named.length === 1 ? named[0] : prefixed;
}

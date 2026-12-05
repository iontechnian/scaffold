// Settling a list or folder link's route on ids (SCAFF-15). `links.ts` builds a link's route from the
// link alone, so `list://WEB/Beta launch` arrives as the list's name and `folder://fol_...` without a
// space; once the overview is loaded, these give the route the app's board uses: the space key, and
// the list's or folder's id.
import type { LinkDescription } from "@scaffold/platform-core";
import type { Overview } from "./api";
import { findFolder, folderSpace } from "./folder-filter";
import type { Route } from "./route";
import { allLists } from "./space-lists";

const LIST_ID = /^lst_[0-9a-z]+$/;
const FOLDER_ID = /^fol_[0-9a-z]+$/;

/**
 * What the route still needs: a patch to replace it with, a link to describe (an id the overview
 * doesn't list, such as an archived list's, whose space only the server knows), or null when it's
 * settled or can't be (an unknown name or space, which the board then shows as it would any other).
 */
export type LinkTargetFix = { patch: Partial<Route> } | { describe: string } | null;

export function settleLinkTarget(route: Route, overview: Overview | null): LinkTargetFix {
  if (route.view !== "space" || !overview) return null;
  const space = route.space ? overview.spaces.find((s) => s.key === route.space) : undefined;
  if (route.space && !space) return null;
  const list = route.list?.trim();
  if (list) {
    if (space) {
      if (allLists(space).some((l) => l.id === list)) return null;
      const named = allLists(space).find((l) => l.name.toLowerCase() === list.toLowerCase());
      return named ? { patch: { list: named.id } } : null;
    }
    const holder = overview.spaces.find((s) => allLists(s).some((l) => l.id === list));
    if (holder) return { patch: { space: holder.key } };
    return LIST_ID.test(list) ? { describe: `list://${list}` } : null;
  }
  const folder = route.filters.folder?.trim();
  if (!folder) return null;
  if (space) {
    const found = findFolder(space, folder);
    return found && found.id !== route.filters.folder ? { patch: { filters: { ...route.filters, folder: found.id } } } : null;
  }
  const holder = folderSpace(overview, folder);
  const found = findFolder(holder, folder);
  if (holder && found) return { patch: { space: holder.key, filters: { ...route.filters, folder: found.id } } };
  return FOLDER_ID.test(folder) ? { describe: `folder://${folder}` } : null;
}

/** The space of a described list or folder (its `parent`, `space://spc_...`), as a patch, or null when it isn't listed. */
export function spaceOfDescription(d: LinkDescription | undefined, overview: Overview): Partial<Route> | null {
  const id = /^space:\/\/(spc_[0-9a-z]+)$/.exec(d?.parent ?? "")?.[1];
  const space = id ? overview.spaces.find((s) => s.id === id) : undefined;
  return space ? { space: space.key } : null;
}

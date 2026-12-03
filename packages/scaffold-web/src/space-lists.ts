import type { ListDTO, SpaceDTO } from "./api";

/** Every visible list of a space: those directly in it, then those in its folders (TASKER-15). */
export function allLists(space: SpaceDTO | undefined): ListDTO[] {
  if (!space) return [];
  return [...space.lists, ...(space.folders ?? []).flatMap((f) => f.lists)];
}

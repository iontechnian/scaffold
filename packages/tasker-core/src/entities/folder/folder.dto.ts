import type { ListDTO } from "../list/list.dto.js";

/** A folder (TASKER-15): an optional group of lists within a space. */
export interface FolderDTO {
  id: string;
  space: string;
  name: string;
  description: string | null;
  position: number;
  /** Present (true) only for archived folders, which overviews hide with their lists. */
  archived?: boolean;
  /** The folder's non-archived lists, in position order. */
  lists: ListDTO[];
}

/**
 * The folder entity's part of SpaceDTO (filled by `FoldersSpacePart`): the space's non-archived
 * folders with their lists. Present only when the space has folders, so a space without any looks
 * as it did before folders existed; SpaceDTO's `lists` then keeps only the lists outside a folder.
 */
export interface FoldersSpacePart {
  folders?: FolderDTO[];
}

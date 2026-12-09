import type { FieldDTO } from "../custom-field/custom-field.dto.js";
import type { FoldersSpacePart } from "../folder/folder.dto.js";
import type { ArchivedListsPart, ListDTO } from "../list/list.dto.js";
import type { StatusDTO } from "../status/status.dto.js";
import type { SpaceGitHubPart } from "./space-github.dto.js";

export interface SpaceDTO extends FoldersSpacePart, ArchivedListsPart, SpaceGitHubPart {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** Present (true) only for archived spaces, which listSpaces/get_overview hide by default. */
  archived?: boolean;
  statuses: StatusDTO[];
  /** The lists outside any folder (all of them when the space has no folders). */
  lists: ListDTO[];
  /** Custom field definitions (non-archived), so agents know what they can set and filter on. */
  fields: FieldDTO[];
}

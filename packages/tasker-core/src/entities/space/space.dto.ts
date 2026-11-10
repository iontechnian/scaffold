import type { FieldDTO } from "../custom-field/custom-field.dto.js";
import type { ListDTO } from "../list/list.dto.js";
import type { StatusDTO } from "../status/status.dto.js";

export interface SpaceDTO {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** Present (true) only for archived spaces, which listSpaces/get_overview hide by default. */
  archived?: boolean;
  statuses: StatusDTO[];
  lists: ListDTO[];
  /** Custom field definitions (non-archived), so agents know what they can set and filter on. */
  fields: FieldDTO[];
}

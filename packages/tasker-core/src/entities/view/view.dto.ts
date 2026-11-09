import type { ViewFilters } from "./view.shapes.js";

export interface ViewDTO {
  id: string;
  name: string;
  /** Space key, or null for an instance-wide view. */
  space: string | null;
  filters: ViewFilters;
  position: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

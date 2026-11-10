import type { StatusCategory } from "./status-category.js";

export interface StatusDTO {
  id: string;
  name: string;
  category: StatusCategory;
  color: string | null;
  position: number;
  /** What this status means in the space's workflow (null when unset). */
  description: string | null;
}

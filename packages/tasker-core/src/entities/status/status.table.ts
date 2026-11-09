export interface StatusesTable {
  id: string;
  space_id: string;
  name: string;
  category: string;
  color: string | null;
  position: number;
  /** What the status means in this space's workflow; read by agents. */
  description: string | null;
}

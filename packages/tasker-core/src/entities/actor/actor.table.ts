export interface ActorsTable {
  id: string;
  kind: string;
  display_name: string | null;
  description: string | null;
  created_at: string;
  last_seen_at: string | null;
}

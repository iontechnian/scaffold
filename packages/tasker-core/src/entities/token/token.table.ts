export interface ApiTokensTable {
  id: string;
  actor_id: string;
  label: string | null;
  /** sha256 of the secret; the secret itself is shown once and never stored. */
  token_hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

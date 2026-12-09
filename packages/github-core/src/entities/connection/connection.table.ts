/** `github_connection`: the instance's one GitHub credential (github.md §3). Internal: never exported, never returned. */
export interface GitHubConnectionTable {
  /** Always `github`: one row per instance. */
  id: string;
  /** The token sealed by platform-core's `SecretBox` for `CONNECTION_TOKEN_PURPOSE`. Never the plaintext. */
  token_sealed: string;
  /** The `SecretBox.keyId` of the key it was sealed under. */
  key_id: string;
  login: string;
  token_last4: string;
  /** JSON array of a classic token's scopes; null for a fine-grained token. */
  scopes: string | null;
  expires_at: string | null;
  connected_by: string;
  connected_at: string;
  verified_at: string;
}

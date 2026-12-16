import { envName, SECRET_KEY_ENV } from "@scaffold/platform-core";
import type { GitHubConnectionStatus } from "./connection.dto.js";
import type { GitHubConnectionTable } from "./connection.table.js";
import { CONNECT_CLI } from "./connection-token.js";
import type { SecretKeyState } from "./secret-key-state.js";

export interface ConnectionState {
  status: GitHubConnectionStatus;
  /** Why it isn't `ok` and what to do; null when it is. */
  reason: string | null;
}

/**
 * A stored connection's state (github.md §3), without decrypting anything: `locked` when the key is
 * unset, malformed or not the one the token was sealed under (`key_id`), `expired` past the expiry
 * GitHub reported, else `ok`. Pure, so the status, the API client factory and later sync agree.
 */
export function connectionState(row: GitHubConnectionTable, key: SecretKeyState, now: string): ConnectionState {
  const name = envName(SECRET_KEY_ENV);
  const reconnect = `reconnect GitHub (\`${CONNECT_CLI}\`, or PUT /api/github/connection)`;
  if (!key.box) {
    return key.error
      ? { status: "locked", reason: `${key.error.message} Fix it, or ${reconnect} once it is valid.` }
      : { status: "locked", reason: `${name} isn't set, so the stored token can't be read. Set it back to the key it was stored under, or set a new key and ${reconnect}.` };
  }
  if (key.box.keyId !== row.key_id) {
    return { status: "locked", reason: `The token was stored under another ${name}. Set the old key back, or ${reconnect}.` };
  }
  if (row.expires_at && row.expires_at <= now) {
    return { status: "expired", reason: `The token expired at ${row.expires_at}. Create a new one on GitHub and ${reconnect}.` };
  }
  return { status: "ok", reason: null };
}

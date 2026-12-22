import type { Timestamptz } from "../user/user.table.js";

/** A signed-in browser (decisions.md D87 (2)): the session cookie's id is never stored, only its sha256. */
export interface SessionsTable {
  id_hash: string;
  actor_id: string;
  created_at: Timestamptz;
  /** 30 days after `last_seen_at`; renewed as the session is used (`SessionService.authenticate`). */
  expires_at: Timestamptz;
  last_seen_at: Timestamptz;
  user_agent: string | null;
}

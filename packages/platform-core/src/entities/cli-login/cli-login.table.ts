import type { Timestamptz } from "../user/user.table.js";

/**
 * A `scaffold login` waiting for a person in the browser (PLAT-22, decisions.md D97). The device
 * code the CLI polls with is never stored, only its sha256; the user code is what the person checks.
 */
export interface CliLoginsTable {
  device_code_hash: string;
  user_code: string;
  /** The label the CLI suggests for its token (the machine's name); the person may change it. */
  label: string | null;
  /** Where the CLI's request came from, shown to the person who approves it. */
  client_address: string | null;
  user_agent: string | null;
  created_at: Timestamptz;
  expires_at: Timestamptz;
  /** Null while it waits. */
  decision: "approved" | "denied" | null;
  decided_by: string | null;
  decided_at: Timestamptz | null;
  /** The approved token's role. */
  role: string | null;
}

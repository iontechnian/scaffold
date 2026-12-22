import type { ColumnType, Generated } from "kysely";

/** A `timestamptz` column: read as a `Date` (node-postgres), written as an ISO string or a `Date`. */
export type Timestamptz = ColumnType<Date, string | Date, string | Date>;

/** A user's password and sign-in state (decisions.md D87); one row per human actor that may sign in. */
export interface UserCredentialsTable {
  actor_id: string;
  /** scrypt of the password with `password_salt` and the three parameters beside it (`password-hash.ts`). */
  password_hash: Buffer;
  password_salt: Buffer;
  /** scrypt's N, r and p for this hash, so the defaults can be raised without breaking stored hashes. */
  scrypt_cost: number;
  scrypt_block_size: number;
  scrypt_parallelization: number;
  /** `admin` or `member`: what the user's sessions may do (D87 (6)); their tokens keep their own. */
  role: string;
  disabled: Generated<boolean>;
  created_at: Timestamptz;
  updated_at: Timestamptz;
  password_changed_at: Timestamptz;
  disabled_at: ColumnType<Date | null, string | Date | null, string | Date | null>;
}

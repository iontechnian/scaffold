import type { Db } from "../../shared/db.js";
import { toRole } from "../actor/role.js";
import type { PasswordHash } from "./password-hash.js";
import type { UserDTO } from "./user.dto.js";

/** A user's stored credential, for checking a password; internal to the user and session services. */
export interface StoredCredential {
  actor_id: string;
  kind: string;
  display_name: string | null;
  role: string;
  disabled: boolean;
  password: PasswordHash;
}

/** Reads of `user_credentials` the user and session services share. Stateless; every method takes the executor. */
export class UserRepository {
  private query(db: Db) {
    return db
      .selectFrom("user_credentials as u")
      .innerJoin("actors as a", "a.id", "u.actor_id")
      .select(["u.actor_id", "a.display_name", "u.role", "u.disabled", "u.created_at", "u.password_changed_at", "u.disabled_at", "a.last_seen_at"]);
  }

  /** Every user, by id. */
  async list(db: Db): Promise<UserDTO[]> {
    return (await this.query(db).orderBy("u.actor_id").execute()).map(toDto);
  }

  async get(db: Db, id: string): Promise<UserDTO | null> {
    const row = await this.query(db).where("u.actor_id", "=", id).executeTakeFirst();
    return row ? toDto(row) : null;
  }

  /** The credential of `id` with its password hash, or null when `id` has none. */
  async credential(db: Db, id: string): Promise<StoredCredential | null> {
    const r = await db
      .selectFrom("user_credentials as u")
      .innerJoin("actors as a", "a.id", "u.actor_id")
      .select(["u.actor_id", "a.kind", "a.display_name", "u.role", "u.disabled", "u.password_hash", "u.password_salt", "u.scrypt_cost", "u.scrypt_block_size", "u.scrypt_parallelization"])
      .where("u.actor_id", "=", id)
      .executeTakeFirst();
    if (!r) return null;
    return {
      actor_id: r.actor_id,
      kind: r.kind,
      display_name: r.display_name,
      role: r.role,
      disabled: r.disabled,
      password: { hash: r.password_hash, salt: r.password_salt, cost: r.scrypt_cost, blockSize: r.scrypt_block_size, parallelization: r.scrypt_parallelization },
    };
  }

  /** The columns that store `hash`, for an insert or an update. */
  passwordColumns(hash: PasswordHash) {
    return { password_hash: hash.hash, password_salt: hash.salt, scrypt_cost: hash.cost, scrypt_block_size: hash.blockSize, scrypt_parallelization: hash.parallelization };
  }
}

interface UserRow {
  actor_id: string;
  display_name: string | null;
  role: string;
  disabled: boolean;
  created_at: Date;
  password_changed_at: Date;
  disabled_at: Date | null;
  last_seen_at: string | null;
}

const toDto = (r: UserRow): UserDTO => ({
  id: r.actor_id,
  display_name: r.display_name,
  role: toRole(r.role),
  disabled: r.disabled,
  created_at: r.created_at.toISOString(),
  password_changed_at: r.password_changed_at.toISOString(),
  disabled_at: r.disabled_at?.toISOString() ?? null,
  last_seen_at: r.last_seen_at,
});

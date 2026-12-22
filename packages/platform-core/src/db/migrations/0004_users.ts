import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Users and sessions (PLAT-16, docs/suite/instance.md §2, decisions.md D87). A user is a human actor
 * with a password: `user_credentials` holds its scrypt hash with the parameters it was made with (so
 * they can be raised later without breaking stored hashes), the role a session acts with (D87 (6);
 * tokens keep their own), and whether the user is disabled. `sessions` holds one row per signed-in
 * browser, keyed by the sha256 of the random id in its cookie (the id itself is never stored), with
 * when it expires (30 days after its last use) and the user agent that signed in.
 *
 * The first migration written for Postgres only (D86 (2)): `timestamptz`, `boolean`, `bytea`, a
 * `check` on the role, and foreign keys to `actors`.
 */
export const m0004_users: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("user_credentials")
      .addColumn("actor_id", "text", (c) => c.primaryKey().references("actors.id"))
      .addColumn("password_hash", "bytea", (c) => c.notNull())
      .addColumn("password_salt", "bytea", (c) => c.notNull())
      .addColumn("scrypt_cost", "integer", (c) => c.notNull())
      .addColumn("scrypt_block_size", "integer", (c) => c.notNull())
      .addColumn("scrypt_parallelization", "integer", (c) => c.notNull())
      .addColumn("role", "text", (c) => c.notNull().defaultTo("member").check(sql`role in ('admin', 'member')`))
      .addColumn("disabled", "boolean", (c) => c.notNull().defaultTo(false))
      .addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("password_changed_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("disabled_at", "timestamptz")
      .execute();
    await db.schema
      .createTable("sessions")
      .addColumn("id_hash", "text", (c) => c.primaryKey())
      .addColumn("actor_id", "text", (c) => c.notNull().references("user_credentials.actor_id").onDelete("cascade"))
      .addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("expires_at", "timestamptz", (c) => c.notNull())
      .addColumn("last_seen_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("user_agent", "text")
      .execute();
    await db.schema.createIndex("sessions_actor").on("sessions").column("actor_id").execute();
    await db.schema.createIndex("sessions_expires").on("sessions").column("expires_at").execute();
  },
};

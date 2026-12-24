import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Browser sign-in for the CLI (PLAT-22, docs/suite/instance.md §4, decisions.md D97): one row per
 * `scaffold login` waiting for a person to approve it. The CLI holds a random device code, stored
 * only as its sha256; the person sees the short user code in the browser and in the terminal. A row
 * lasts 10 minutes, and goes when the CLI collects its answer. No token is stored: the token is
 * issued when the CLI collects an approved request, for the person who approved it.
 */
export const m0006_cli_logins: Migration = {
  async up(db: Kysely<any>) {
    await db.schema
      .createTable("cli_logins")
      .addColumn("device_code_hash", "text", (c) => c.primaryKey())
      .addColumn("user_code", "text", (c) => c.notNull().unique())
      .addColumn("label", "text")
      .addColumn("client_address", "text")
      .addColumn("user_agent", "text")
      .addColumn("created_at", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
      .addColumn("expires_at", "timestamptz", (c) => c.notNull())
      .addColumn("decision", "text", (c) => c.check(sql`decision in ('approved', 'denied')`))
      .addColumn("decided_by", "text", (c) => c.references("actors.id").onDelete("cascade"))
      .addColumn("decided_at", "timestamptz")
      .addColumn("role", "text", (c) => c.check(sql`role in ('admin', 'member')`))
      .execute();
    await db.schema.createIndex("cli_logins_expires").on("cli_logins").column("expires_at").execute();
  },
};

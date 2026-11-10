import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0002_agent_identities: Migration = {
  async up(db: Kysely<any>) {
    // Agent personas (e.g. "reviewer" / "Reviewer") with a role description, and a `via`
    // column recording which connection actually performed an action on a persona's behalf.
    await db.schema.alterTable("actors").addColumn("description", "text").execute();
    await db.schema.alterTable("activity").addColumn("via", "text").execute();
    await db.schema.alterTable("comments").addColumn("via", "text").execute();
  },
};

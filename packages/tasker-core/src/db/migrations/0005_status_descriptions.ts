import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0005_status_descriptions: Migration = {
  async up(db: Kysely<any>) {
    // TASKER-5: a free-text description per status, so agents know what a status is for
    // (spaces already have one).
    await db.schema.alterTable("statuses").addColumn("description", "text").execute();
  },
};

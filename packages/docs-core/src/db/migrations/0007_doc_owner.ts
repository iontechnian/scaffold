import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const m0007_doc_owner: Migration = {
  async up(db: Kysely<any>) {
    // DOCS-18 (docs/suite/docs.md §10.4, decisions.md D100): a doc owned by a page, a diagram drawn
    // for it. An owned doc also has `parent_id` = its page, so archiving, restoring and deleting the
    // page take it along through the subtree rules; `owner_id` hides it from trees and lists it on
    // its page. The index serves the page's `diagrams` and the checks for owned docs.
    await db.schema.alterTable("docs").addColumn("owner_id", "text", (c) => c.references("docs.id")).execute();
    await db.schema.createIndex("docs_owner_idx").on("docs").column("owner_id").execute();
  },
};

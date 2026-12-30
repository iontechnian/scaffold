import type { Migration } from "kysely/migration";
import { m0001_collections } from "./0001_collections.js";
import { m0002_docs } from "./0002_docs.js";
import { m0003_assets } from "./0003_assets.js";
import { m0004_uploads } from "./0004_uploads.js";
import { m0005_attachments } from "./0005_attachments.js";
import { m0006_collection_folders } from "./0006_collection_folders.js";
import { m0007_doc_owner } from "./0007_doc_owner.js";

/**
 * Docs' migrations, keyed by the name the database records, each prefixed `docs/` (platform.md §4).
 * They run after Tasker's and the platform's (decisions.md D25), so they may rely on the platform's
 * tables but not on Tasker's. Add `NNNN_name.ts` next to this file and register it here as
 * `"docs/NNNN_name"`; never edit a merged migration.
 *
 * Each migration runs inside its pass's transaction (decisions.md D29): it can't call
 * `db.transaction()`, and never rebuilds (drops and re-creates) a table others reference.
 */
export const migrations: Record<string, Migration> = {
  "docs/0001_collections": m0001_collections,
  "docs/0002_docs": m0002_docs,
  "docs/0003_assets": m0003_assets,
  "docs/0004_uploads": m0004_uploads,
  "docs/0005_attachments": m0005_attachments,
  "docs/0006_collection_folders": m0006_collection_folders,
  "docs/0007_doc_owner": m0007_doc_owner,
};

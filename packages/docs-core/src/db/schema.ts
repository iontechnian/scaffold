/**
 * Docs' database type: every Docs table, one line each, on top of the platform's (`PlatformDB`).
 * Table interfaces live with their entity. Dialect-neutral like Tasker's: text and integer columns,
 * ISO-8601 timestamps as text, JSON as text.
 */
import type { PlatformDB } from "@scaffold/platform-core";
import type { CollectionsTable } from "../entities/collection/collection.table.js";
import type { DocsTable } from "../entities/doc/doc.table.js";
import type { AssetsTable } from "../entities/asset/asset.table.js";
import type { UploadsTable } from "../entities/upload/upload.table.js";
import type { AttachmentsTable } from "../entities/attachment/attachment.table.js";

export interface DocsDB extends PlatformDB {
  collections: CollectionsTable;
  docs: DocsTable;
  assets: AssetsTable;
  uploads: UploadsTable;
  attachments: AttachmentsTable;
}

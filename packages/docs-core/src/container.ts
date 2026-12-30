import { ActivityLogger, type ActorScope, type PlatformServices, type Root as PlatformRoot } from "@scaffold/platform-core";
import type { DocsDB } from "./db/schema.js";
import type { DocsRoot } from "./docs-root.js";
import { AssetRepository } from "./entities/asset/asset.repository.js";
import { AssetService } from "./entities/asset/asset.service.js";
import { UploadExpiry } from "./entities/upload/upload-expiry.js";
import { UploadRepository } from "./entities/upload/upload.repository.js";
import { UploadService } from "./entities/upload/upload.service.js";
import { AttachmentRepository } from "./entities/attachment/attachment.repository.js";
import { AttachmentService } from "./entities/attachment/attachment.service.js";
import { CollectionFolders } from "./entities/collection/collection-folders.js";
import { CollectionRepository } from "./entities/collection/collection.repository.js";
import { CollectionService } from "./entities/collection/collection.service.js";
import { blockKinds, NO_BLOCKS } from "./entities/block/block-kinds.js";
import { BlockService } from "./entities/block/block.service.js";
import { bindTaskList } from "./entities/block/task-list.port.js";
import { docKinds, NO_KINDS } from "./entities/doc/doc-kinds.js";
import { DocSearchService } from "./entities/doc/doc-search.service.js";
import { DocRepository } from "./entities/doc/doc.repository.js";
import { DocService } from "./entities/doc/doc.service.js";
import type { DocsNeeds } from "./needs.js";

/** The root scope (platform-core's `Root`) seen through Docs' tables. */
export type Root = PlatformRoot<DocsDB>;
// The container takes `DocsRoot`, which adds Docs' root dependencies (the blob store) to it (decisions.md D34).

/**
 * Docs' composition root, like Tasker's `container.ts`: wires every Docs repository and service for
 * one actor scope with plain constructor injection. Runs once per scope (per HTTP request), so it
 * only allocates small objects. `platform` holds the platform's services, including the link
 * registry, through which Docs reaches other modules' objects (`space://`) without importing them.
 *
 * To add an entity: construct its repository and service below and add it to the returned object.
 */
export function createDocsServices(root: DocsRoot, scope: ActorScope, platform: PlatformServices, needs: DocsNeeds = {}) {
  const { db, clock, ids, blobs } = root;
  const { links } = platform;

  // Repositories: stateless lookups that take the executor per call.
  const collectionRepo = new CollectionRepository();
  const docRepo = new DocRepository(collectionRepo);
  const uploadRepo = new UploadRepository();
  // An upload's PUT and expiry carry no caller of their own, so they are logged as whoever requested the upload.
  const activityFor = (requester: ActorScope) => new ActivityLogger(requester, clock, ids, links);
  const assetRepo = new AssetRepository(new UploadExpiry(uploadRepo, activityFor, clock));
  const kinds = docKinds(needs.kinds ?? NO_KINDS, needs.blocks ?? NO_BLOCKS);
  // Tasks blocks are checked and read as this scope's caller (docs.md §10.2).
  const taskList = needs.taskList ? bindTaskList(needs.taskList, { root, scope, platform }) : undefined;
  // Docs' entries carry explicit subjects (`doc://...`), so the logger needs no default.
  const activity = new ActivityLogger(scope, clock, ids, links);

  // Services.
  const collections = new CollectionService(db, scope, collectionRepo, new CollectionFolders(links), links, activity, clock, ids);
  const docs = new DocService(db, scope, collectionRepo, docRepo, kinds, activity, clock, ids, assetRepo, links, taskList);
  const assets = new AssetService(db, scope, assetRepo, blobs, activity, clock, ids);
  const docSearch = new DocSearchService(db, collectionRepo, blockKinds(needs.blocks ?? NO_BLOCKS));
  const blocks = new BlockService(db, docRepo, blockKinds(needs.blocks ?? NO_BLOCKS), links, taskList);
  const uploads = new UploadService(db, scope, assetRepo, uploadRepo, assets, activity, activityFor, clock, ids);
  const attachments = new AttachmentService(db, scope, new AttachmentRepository(), docRepo, assetRepo, links, activity, clock, ids, needs.subjectActivity);

  return {
    collections,
    docs,
    docSearch,
    blocks,
    assets,
    uploads,
    attachments,
  };
}

/** Docs' own services, as its module contributes them. */
export type DocsServices = ReturnType<typeof createDocsServices>;
/** `svc.services` as Docs' adapters see it: the platform's services plus Docs'. */
export type Services = PlatformServices & DocsServices;

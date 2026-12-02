import { ActivityLogger, type ActorScope, type PlatformServices, type Root as PlatformRoot } from "@scaffold/platform-core";
import type { DocsDB } from "./db/schema.js";
import { CollectionRepository } from "./entities/collection/collection.repository.js";
import { CollectionService } from "./entities/collection/collection.service.js";
import { DocKindRegistry } from "./entities/doc/doc-kind.js";
import { DocRepository } from "./entities/doc/doc.repository.js";
import { DocService } from "./entities/doc/doc.service.js";
import { fileKind } from "./entities/doc/file.kind.js";
import { markdownKind } from "./entities/doc/markdown.kind.js";
import type { DocsNeeds } from "./needs.js";

/** The root scope (platform-core's `Root`) seen through Docs' tables. */
export type Root = PlatformRoot<DocsDB>;

/**
 * Docs' composition root, like Tasker's `container.ts`: wires every Docs repository and service for
 * one actor scope with plain constructor injection. Runs once per scope (per HTTP request), so it
 * only allocates small objects. `platform` holds the platform's services, including the link
 * registry, through which Docs reaches other modules' objects (`space://`) without importing them.
 *
 * To add an entity: construct its repository and service below and add it to the returned object.
 */
export function createDocsServices(root: Root, scope: ActorScope, platform: PlatformServices, needs: DocsNeeds = {}) {
  const { db, clock, ids } = root;
  const { links } = platform;

  // Repositories: stateless lookups that take the executor per call.
  const collectionRepo = new CollectionRepository();
  const docRepo = new DocRepository(collectionRepo);
  // Doc kinds: Docs' own, then those other modules contribute through its needs.
  const kinds = new DocKindRegistry([markdownKind, fileKind, ...(needs.kinds ?? [])]);
  // Docs' entries carry explicit subjects (`doc://...`), so the logger needs no default.
  const activity = new ActivityLogger(scope, clock, ids, links);

  // Services.
  const collections = new CollectionService(db, scope, collectionRepo, links, activity, clock, ids);
  const docs = new DocService(db, scope, collectionRepo, docRepo, kinds, activity, clock, ids);

  return {
    collections,
    docs,
  };
}

/** Docs' own services, as its module contributes them. */
export type DocsServices = ReturnType<typeof createDocsServices>;
/** `svc.services` as Docs' adapters see it: the platform's services plus Docs'. */
export type Services = PlatformServices & DocsServices;

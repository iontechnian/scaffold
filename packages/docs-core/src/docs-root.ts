import type { Root as PlatformRoot } from "@scaffold/platform-core";
import type { DocsDB } from "./db/schema.js";
import type { BlobStore } from "./blob/blob-store.js";
import { resolveDataDir } from "./blob/data-dir.js";
import { FsBlobStore } from "./blob/fs.blob-store.js";
import { UnconfiguredBlobStore } from "./blob/unconfigured.blob-store.js";

/** The root scope as Docs sees it: the platform's, plus what Docs shares across every scope. */
export interface DocsRoot extends PlatformRoot<DocsDB> {
  /** File contents (docs/suite/docs.md §3). One store per opened database, shared by every scope. */
  blobs: BlobStore;
}

const roots = new WeakMap<PlatformRoot<any>, DocsRoot>();

/**
 * Docs' root dependencies for an opened database, created on the first scope and reused by every
 * later one (`Scaffold.open` passes the same `root` to each scope's `createServices`). Construction
 * does no I/O. The blob store is a filesystem store in `resolveDataDir`'s directory, or, when
 * `SCAFFOLD_DATA_DIR` is refused (`~name`), a store whose every call fails with that error.
 */
export function docsRoot(root: PlatformRoot<any>): DocsRoot {
  let docs = roots.get(root);
  if (!docs) {
    docs = { ...(root as PlatformRoot<DocsDB>), blobs: blobStoreFor() };
    roots.set(root, docs);
  }
  return docs;
}

function blobStoreFor(): BlobStore {
  try {
    return new FsBlobStore(resolveDataDir());
  } catch (err) {
    return new UnconfiguredBlobStore(err as Error);
  }
}

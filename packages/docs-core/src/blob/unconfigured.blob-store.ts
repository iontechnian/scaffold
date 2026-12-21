import type { ReadableStream } from "node:stream/web";
import type { BlobStore } from "./blob-store.js";

/**
 * The store of a process whose data dir was refused (`SCAFFOLD_DATA_DIR` naming another user's
 * `~name`): every call fails with the error `resolveDataDir` gave, which names the variable to fix.
 * Lets the docs module open, and everything but files work, in processes that never store any.
 */
export class UnconfiguredBlobStore implements BlobStore {
  constructor(private readonly error: Error) {}

  put(): Promise<void> {
    return Promise.reject(this.error);
  }
  get(): Promise<ReadableStream<Uint8Array> | null> {
    return Promise.reject(this.error);
  }
  has(): Promise<boolean> {
    return Promise.reject(this.error);
  }
}

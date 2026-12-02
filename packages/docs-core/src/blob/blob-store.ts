import type { ReadableStream } from "node:stream/web";

/**
 * A byte range of a blob, as HTTP's `Range: bytes=start-end` has it: `start` is the first byte
 * (0-based) and `end` the last one, inclusive. `end` defaults to the last byte and is clamped to it;
 * a `start` past the end gives an empty stream. The caller answers 416 itself, since it knows the
 * size from the asset's metadata.
 */
export interface ByteRange {
  start: number;
  end?: number;
}

/**
 * Where Docs keeps file contents (docs/suite/docs.md §3, decisions.md D8): outside the database,
 * addressed by the sha256 of the content (64 lowercase hex characters). The database keeps the
 * metadata and the hash.
 *
 * - `put` streams `body` in, hashing it as it goes, and stores it only if the hash matches
 *   (`VALIDATION` otherwise). A body that fails part-way stores nothing. Idempotent: putting a hash
 *   that is already stored succeeds (the body is still read and checked), and concurrent puts of the
 *   same hash are safe.
 * - `get` returns the content, or a byte range of it, or null when the hash isn't stored.
 * - `has` says whether the hash is stored.
 *
 * Blobs are never deleted here; collecting unreferenced ones is a later admin command.
 */
export interface BlobStore {
  put(sha256: string, body: AsyncIterable<Uint8Array>): Promise<void>;
  get(sha256: string, range?: ByteRange): Promise<ReadableStream<Uint8Array> | null>;
  has(sha256: string): Promise<boolean>;
}

import { createHash } from "node:crypto";
import { ReadableStream } from "node:stream/web";
import { checkSha256, hashMismatch, rangeBounds } from "./blob-hash.js";
import type { BlobStore, ByteRange } from "./blob-store.js";

/**
 * A `BlobStore` in memory, for tests and for an in-memory database (`sqlite::memory:`), where
 * nothing outlives the process anyway. Same contract as `FsBlobStore`.
 */
export class MemoryBlobStore implements BlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async put(sha256: string, body: AsyncIterable<Uint8Array>): Promise<void> {
    checkSha256(sha256);
    const hash = createHash("sha256");
    const chunks: Uint8Array[] = [];
    for await (const chunk of body) {
      hash.update(chunk);
      chunks.push(Uint8Array.from(chunk)); // a copy: the caller may reuse its buffer
    }
    const actual = hash.digest("hex");
    if (actual !== sha256) throw hashMismatch(sha256, actual);
    if (!this.blobs.has(sha256)) this.blobs.set(sha256, concat(chunks));
  }

  async get(sha256: string, range?: ByteRange): Promise<ReadableStream<Uint8Array> | null> {
    checkSha256(sha256);
    const blob = this.blobs.get(sha256);
    if (!blob) return null;
    const { start, endExclusive } = rangeBounds(range, blob.length);
    const bytes = blob.slice(start, endExclusive);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        if (bytes.length) controller.enqueue(bytes);
        controller.close();
      },
    });
  }

  async has(sha256: string): Promise<boolean> {
    checkSha256(sha256);
    return this.blobs.has(sha256);
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

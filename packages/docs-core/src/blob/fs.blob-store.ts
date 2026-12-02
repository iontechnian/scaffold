import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { checkSha256, hashMismatch, rangeBounds } from "./blob-hash.js";
import type { BlobStore, ByteRange } from "./blob-store.js";

/**
 * A `BlobStore` on the filesystem (docs/suite/docs.md §3): each blob is the file
 * `<dataDir>/blobs/ab/cd/<sha256>` (`ab` and `cd` are the hash's first two pairs of characters).
 *
 * A put streams into its own temporary file under `<dataDir>/blobs/tmp/` (same filesystem, so the
 * rename is atomic), hashing as it writes, flushes it to disk and renames it into place only when
 * the hash matches. A failed or mismatched put deletes its temporary file, so a partial blob is
 * never visible under its hash. Concurrent puts of one hash each write their own temporary file;
 * the contents are identical, so whichever rename lands last changes nothing, and a rename refused
 * because another put's file is already there (Windows, while it is being read) counts as stored.
 *
 * The constructor does no I/O: directories are created by the first put.
 */
export class FsBlobStore implements BlobStore {
  readonly root: string;

  /** `dataDir` is `SCAFFOLD_DATA_DIR` (or its default); blobs go under its `blobs/` folder. */
  constructor(dataDir: string) {
    this.root = join(dataDir, "blobs");
  }

  /** Where a hash's file is (whether or not it is stored). */
  pathOf(sha256: string): string {
    checkSha256(sha256);
    return join(this.root, sha256.slice(0, 2), sha256.slice(2, 4), sha256);
  }

  async put(sha256: string, body: AsyncIterable<Uint8Array>): Promise<void> {
    const target = this.pathOf(sha256);
    const tmpDir = join(this.root, "tmp");
    await mkdir(tmpDir, { recursive: true });
    const tmp = join(tmpDir, `${sha256.slice(0, 8)}-${process.pid}-${randomBytes(8).toString("hex")}`);
    try {
      const hash = createHash("sha256");
      const file = await open(tmp, "wx");
      try {
        for await (const chunk of body) {
          hash.update(chunk);
          await file.write(chunk);
        }
        await file.sync();
      } finally {
        await file.close();
      }
      const actual = hash.digest("hex");
      if (actual !== sha256) throw hashMismatch(sha256, actual);
      if (await this.has(sha256)) return; // already stored: identical content, nothing to do
      await mkdir(dirname(target), { recursive: true });
      try {
        await rename(tmp, target);
      } catch (err) {
        if (!(await this.has(sha256))) throw err;
      }
    } finally {
      await rm(tmp, { force: true }); // gone already after a successful rename
    }
  }

  async get(sha256: string, range?: ByteRange): Promise<ReadableStream<Uint8Array> | null> {
    const path = this.pathOf(sha256);
    const size = await fileSize(path);
    if (size === null) return null;
    const { start, endExclusive } = rangeBounds(range, size);
    if (endExclusive === start) return Readable.toWeb(Readable.from([])) as ReadableStream<Uint8Array>;
    // createReadStream's `end` is inclusive, like ByteRange's.
    return Readable.toWeb(createReadStream(path, { start, end: endExclusive - 1 })) as ReadableStream<Uint8Array>;
  }

  async has(sha256: string): Promise<boolean> {
    return (await fileSize(this.pathOf(sha256))) !== null;
  }
}

/** The size of a stored blob's file, or null when there is none. Other errors (permissions) are thrown. */
async function fileSize(path: string): Promise<number | null> {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : null;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
}

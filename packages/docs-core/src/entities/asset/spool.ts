import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, rm, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invalid } from "@scaffold/platform-core";
import { formatBytes } from "./asset-limits.js";

/** How much of the start of the content is kept for sniffing its type and reading image headers. */
export const HEAD_BYTES = 64 * 1024;
/** Content up to this size stays in memory; larger content goes to a temporary file. */
const IN_MEMORY = 4 * 1024 * 1024;

/** Content read once: its hash, size and first bytes, and the bytes again for the blob store. */
export interface Spooled {
  sha256: string;
  size: number;
  /** The first `HEAD_BYTES` (fewer if the content is shorter). */
  head: Uint8Array;
  /** With `checkText`: whether the whole content is UTF-8 without NUL bytes. Null without it. */
  text: boolean | null;
  /** The content again, from the start. Can be read more than once. */
  body(): AsyncIterable<Uint8Array>;
  /** Removes the temporary file, if one was used. Always call it, also after a failure. */
  dispose(): Promise<void>;
}

/**
 * Reads a stream once, hashing it and keeping its first bytes, and holds it (in memory, or in a
 * temporary file once it outgrows `IN_MEMORY`) so it can be checked before it is stored: the blob
 * store's `put` needs the hash up front. Content over `maxBytes` fails with VALIDATION as soon as
 * it crosses the limit, without reading the rest. With `checkText`, every byte is also checked for
 * being UTF-8 without NUL (text types must be text throughout, not only in the sniffed head).
 */
export async function spool(source: AsyncIterable<Uint8Array>, maxBytes: number, opts: { checkText?: boolean } = {}): Promise<Spooled> {
  const hash = createHash("sha256");
  const head = new Uint8Array(HEAD_BYTES);
  let headLength = 0;
  let size = 0;
  let chunks: Uint8Array[] | null = [];
  let dir: string | null = null;
  let file: FileHandle | null = null;
  const decoder = opts.checkText ? new TextDecoder("utf-8", { fatal: true }) : null;
  let text: boolean | null = decoder ? true : null;
  const dispose = async () => {
    await file?.close().catch(() => {});
    file = null;
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = null;
  };
  try {
    for await (const chunk of source) {
      size += chunk.length;
      if (size > maxBytes) {
        throw invalid(`The file is larger than ${formatBytes(maxBytes)}, the most the server stores.`, "Send a smaller file (compress or trim it), or ask the server's admin to raise SCAFFOLD_MAX_UPLOAD_MB.");
      }
      hash.update(chunk);
      if (decoder && text) {
        try {
          decoder.decode(chunk, { stream: true });
          if (chunk.includes(0)) text = false;
        } catch {
          text = false;
        }
      }
      if (headLength < HEAD_BYTES) {
        const take = chunk.subarray(0, HEAD_BYTES - headLength);
        head.set(take, headLength);
        headLength += take.length;
      }
      if (chunks && size > IN_MEMORY) {
        dir = await mkdtemp(join(tmpdir(), "scaffold-spool-"));
        file = await open(join(dir, "content"), "w");
        for (const c of chunks) await writeAll(file, c);
        chunks = null;
      }
      if (chunks) chunks.push(Uint8Array.from(chunk)); // a copy: the source may reuse its buffer
      else await writeAll(file!, chunk);
    }
    if (decoder && text) {
      try {
        decoder.decode(); // a character cut off at the very end is invalid
      } catch {
        text = false;
      }
    }
    if (file) {
      await file.close();
      file = null;
    }
  } catch (err) {
    await dispose();
    throw err;
  }
  const path = dir ? join(dir, "content") : null;
  const held = chunks;
  return {
    sha256: hash.digest("hex"),
    size,
    head: head.slice(0, headLength),
    text,
    body: () => (path ? createReadStream(path) : fromChunks(held!)),
    dispose,
  };
}

async function writeAll(file: FileHandle, chunk: Uint8Array) {
  let at = 0;
  while (at < chunk.length) at += (await file.write(chunk, at, chunk.length - at)).bytesWritten;
}

async function* fromChunks(chunks: readonly Uint8Array[]): AsyncIterable<Uint8Array> {
  yield* chunks;
}

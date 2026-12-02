// The BlobStore contract (docs/suite/docs.md §3), run against every store by blob-stores.test.ts.
import { createHash } from "node:crypto";
import type { ReadableStream } from "node:stream/web";
import { ScaffoldError } from "@scaffold/platform-core";
import { describe, expect, it } from "vitest";
import type { BlobStore } from "../src/index.js";

export const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
export const bytesOf = (text: string) => new TextEncoder().encode(text);

/** A body delivered in chunks of `size` bytes, yielding to the event loop between them. */
export async function* chunked(bytes: Uint8Array, size = 3): AsyncIterable<Uint8Array> {
  for (let i = 0; i < bytes.length; i += size) {
    await new Promise((r) => setImmediate(r));
    yield bytes.slice(i, i + size);
  }
}

/** A body that sends `before` and then fails, like an upload whose connection drops. */
export async function* failing(before: Uint8Array): AsyncIterable<Uint8Array> {
  yield* chunked(before);
  throw new Error("connection reset");
}

export async function read(stream: ReadableStream<Uint8Array> | null): Promise<string | null> {
  if (!stream) return null;
  const parts: Uint8Array[] = [];
  for await (const chunk of stream) parts.push(chunk);
  return Buffer.concat(parts).toString("utf8");
}

async function rejection(p: Promise<unknown>): Promise<any> {
  return p.then(
    () => {
      throw new Error("expected a rejection");
    },
    (e) => e,
  );
}

export interface StoreFixture {
  store: BlobStore;
  /** Files a store left behind outside its blobs (temporary files); [] for stores without any. */
  leftovers(): Promise<string[]>;
}

export function blobStoreContract(name: string, make: () => Promise<StoreFixture>) {
  describe(`${name}: the BlobStore contract`, () => {
    const text = "The quick brown fox jumps over the lazy dog.";
    const hash = sha(text);

    it("round-trips content streamed in chunks, and says what it has", async () => {
      const { store } = await make();
      expect(await store.has(hash)).toBe(false);
      expect(await store.get(hash)).toBeNull();
      await store.put(hash, chunked(bytesOf(text)));
      expect(await store.has(hash)).toBe(true);
      expect(await read(await store.get(hash))).toBe(text);
      expect(await read(await store.get(hash))).toBe(text); // readable more than once
    });

    it("stores empty content and binary content byte for byte", async () => {
      const { store } = await make();
      await store.put(sha(""), chunked(new Uint8Array()));
      expect(await read(await store.get(sha("")))).toBe("");
      const binary = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 37) % 256);
      await store.put(sha(binary), chunked(binary, 4096));
      const parts: Uint8Array[] = [];
      for await (const c of (await store.get(sha(binary)))!) parts.push(c);
      expect(Buffer.concat(parts).equals(Buffer.from(binary))).toBe(true);
    });

    it("is idempotent: a second put of the same hash succeeds and changes nothing", async () => {
      const { store, leftovers } = await make();
      await store.put(hash, chunked(bytesOf(text)));
      await store.put(hash, chunked(bytesOf(text)));
      expect(await read(await store.get(hash))).toBe(text);
      expect(await leftovers()).toEqual([]);
    });

    it("reads byte ranges, end inclusive, clamped to the content", async () => {
      const { store } = await make();
      await store.put(hash, chunked(bytesOf(text)));
      expect(await read(await store.get(hash, { start: 4, end: 8 }))).toBe("quick");
      expect(await read(await store.get(hash, { start: 40 }))).toBe("dog.");
      expect(await read(await store.get(hash, { start: 0, end: 0 }))).toBe("T");
      expect(await read(await store.get(hash, { start: 40, end: 1000 }))).toBe("dog.");
      expect(await read(await store.get(hash, { start: 44 }))).toBe("");
      expect(await read(await store.get(hash, { start: 500, end: 600 }))).toBe("");
      expect(await store.get(sha("missing"), { start: 1 })).toBeNull();
    });

    it("refuses a malformed range", async () => {
      const { store } = await make();
      await store.put(hash, chunked(bytesOf(text)));
      for (const range of [{ start: -1 }, { start: 5, end: 4 }, { start: 1.5 }, { start: 0, end: Number.NaN }]) {
        const err = await rejection(store.get(hash, range));
        expect(err).toBeInstanceOf(ScaffoldError);
        expect(err.code).toBe("VALIDATION");
        expect(err.hint).toBeTruthy();
      }
    });

    it("refuses content whose hash doesn't match, and stores nothing", async () => {
      const { store, leftovers } = await make();
      const err = await rejection(store.put(hash, chunked(bytesOf(text + "!"))));
      expect(err).toBeInstanceOf(ScaffoldError);
      expect(err.code).toBe("VALIDATION");
      expect(err.message).toContain(sha(text + "!"));
      expect(err.hint).toBeTruthy();
      expect(await store.has(hash)).toBe(false);
      expect(await store.has(sha(text + "!"))).toBe(false);
      expect(await leftovers()).toEqual([]);
    });

    it("never exposes a partial write: a body that fails part-way stores nothing", async () => {
      const { store, leftovers } = await make();
      const err = await rejection(store.put(hash, failing(bytesOf(text.slice(0, 20)))));
      expect(err.message).toBe("connection reset");
      expect(await store.has(hash)).toBe(false);
      expect(await store.get(hash)).toBeNull();
      expect(await leftovers()).toEqual([]);
      // The same content arrives in full later and is stored.
      await store.put(hash, chunked(bytesOf(text)));
      expect(await read(await store.get(hash))).toBe(text);
    });

    it("hides a put in progress until it completes", async () => {
      const { store } = await make();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      async function* slow() {
        yield bytesOf(text.slice(0, 10));
        await gate;
        yield bytesOf(text.slice(10));
      }
      const put = store.put(hash, slow());
      await new Promise((r) => setTimeout(r, 20));
      expect(await store.has(hash)).toBe(false);
      expect(await store.get(hash)).toBeNull();
      release();
      await put;
      expect(await read(await store.get(hash))).toBe(text);
    });

    it("handles concurrent puts of the same hash", async () => {
      const { store, leftovers } = await make();
      const big = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 7) % 251);
      const h = sha(big);
      await Promise.all(Array.from({ length: 12 }, () => store.put(h, chunked(big, 8192))));
      const parts: Uint8Array[] = [];
      for await (const c of (await store.get(h))!) parts.push(c);
      expect(Buffer.concat(parts).equals(Buffer.from(big))).toBe(true);
      expect(await leftovers()).toEqual([]);
    });

    it("keeps a stored blob readable while the same hash is put again", async () => {
      const { store } = await make();
      await store.put(hash, chunked(bytesOf(text)));
      const reading = store.get(hash).then(read);
      await Promise.all([store.put(hash, chunked(bytesOf(text))), store.put(hash, chunked(bytesOf(text)))]);
      expect(await reading).toBe(text);
    });

    it("refuses a hash that isn't 64 lowercase hex characters", async () => {
      const { store } = await make();
      for (const bad of ["", "abc", hash.toUpperCase(), `../../${hash.slice(6)}`, `${hash}0`]) {
        const err = await rejection(store.put(bad, chunked(bytesOf(text))));
        expect(err).toBeInstanceOf(ScaffoldError);
        expect(err.code).toBe("VALIDATION");
        expect((await rejection(store.has(bad))).code).toBe("VALIDATION");
        expect((await rejection(store.get(bad))).code).toBe("VALIDATION");
      }
    });
  });
}

// DOCS-3: both blob stores pass the same contract; FsBlobStore's layout on disk.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FsBlobStore, MemoryBlobStore } from "../src/index.js";
import { blobStoreContract, bytesOf, chunked, sha } from "./blob-store.contract.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "scaffold-blobs-"));
  dirs.push(dir);
  return dir;
}

blobStoreContract("MemoryBlobStore", async () => ({ store: new MemoryBlobStore(), leftovers: async () => [] }));

blobStoreContract("FsBlobStore", async () => {
  const store = new FsBlobStore(tempDir());
  // Temporary files live in blobs/tmp; a finished or failed put must leave none.
  const leftovers = async () => readdir(join(store.root, "tmp")).catch(() => []);
  return { store, leftovers };
});

describe("FsBlobStore on disk", () => {
  it("stores a blob at <data dir>/blobs/ab/cd/<sha256>", async () => {
    const dir = tempDir();
    const store = new FsBlobStore(dir);
    const h = sha("hello");
    await store.put(h, chunked(bytesOf("hello")));
    const path = join(dir, "blobs", h.slice(0, 2), h.slice(2, 4), h);
    expect(store.pathOf(h)).toBe(path);
    expect(readFileSync(path, "utf8")).toBe("hello");
    expect(readdirSync(join(dir, "blobs")).sort()).toEqual([h.slice(0, 2), "tmp"].sort());
  });

  it("does no I/O until the first put", async () => {
    const dir = join(tempDir(), "not-yet");
    const store = new FsBlobStore(dir);
    expect(await store.has(sha("x"))).toBe(false);
    expect(await store.get(sha("x"))).toBeNull();
    expect(() => readdirSync(dir)).toThrow();
    await store.put(sha("x"), chunked(bytesOf("x")));
    expect(await store.has(sha("x"))).toBe(true);
  });

  it("finds blobs another store instance on the same directory wrote", async () => {
    const dir = tempDir();
    await new FsBlobStore(dir).put(sha("shared"), chunked(bytesOf("shared")));
    expect(await new FsBlobStore(dir).has(sha("shared"))).toBe(true);
  });
});

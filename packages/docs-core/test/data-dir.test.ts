// DOCS-3: where Docs keeps its files, and the store each opened database gets.
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Scaffold, ScaffoldError, defaultIdGenerator, systemClock, type Root } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { FsBlobStore, MemoryBlobStore, docsModule, docsRoot, resolveDataDir } from "../src/index.js";
import { chunked, bytesOf, sha } from "./blob-store.contract.js";

const sqliteFile = { driver: "sqlite", path: resolve("/srv/scaffold/tasker.db") } as const;
const memory = { driver: "sqlite", path: ":memory:" } as const;
const postgres = { driver: "postgres", connectionString: "postgres://u:secret@db/x" } as const;

describe("resolveDataDir", () => {
  it("defaults to the SQLite file's directory", () => {
    expect(resolveDataDir(sqliteFile, {})).toBe(resolve("/srv/scaffold"));
  });

  it("uses SCAFFOLD_DATA_DIR when set, expanding ~, for any database", () => {
    expect(resolveDataDir(sqliteFile, { SCAFFOLD_DATA_DIR: "/var/files" })).toBe(resolve("/var/files"));
    expect(resolveDataDir(postgres, { SCAFFOLD_DATA_DIR: " /var/files " })).toBe(resolve("/var/files"));
    expect(resolveDataDir(memory, { SCAFFOLD_DATA_DIR: "~/files" })).toBe(join(homedir(), "files"));
    // The image's default comes last, like every other variable.
    expect(resolveDataDir(postgres, { SCAFFOLD_DEFAULT_DATA_DIR: "/data" })).toBe(resolve("/data"));
    expect(resolveDataDir(postgres, { SCAFFOLD_DEFAULT_DATA_DIR: "/data", SCAFFOLD_DATA_DIR: "/mine" })).toBe(resolve("/mine"));
  });

  it("is null for an in-memory database without SCAFFOLD_DATA_DIR", () => {
    expect(resolveDataDir(memory, {})).toBeNull();
    expect(resolveDataDir(memory, { SCAFFOLD_DATA_DIR: "  " })).toBeNull();
  });

  it("refuses Postgres without SCAFFOLD_DATA_DIR, naming the variable", () => {
    let err: any;
    try {
      resolveDataDir(postgres, {});
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ScaffoldError);
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain("SCAFFOLD_DATA_DIR");
    expect(err.hint).toContain("SCAFFOLD_DATA_DIR");
    expect(err.message + err.hint).not.toContain("secret");
  });
});

describe("docsRoot", () => {
  const saved = process.env.SCAFFOLD_DATA_DIR;
  afterEach(() => {
    if (saved === undefined) delete process.env.SCAFFOLD_DATA_DIR;
    else process.env.SCAFFOLD_DATA_DIR = saved;
  });
  const rootFor = (database: Root["database"]): Root => ({ db: {} as Root["db"], location: "test", database, clock: systemClock, ids: defaultIdGenerator });

  it("creates the store once per opened database, not per scope", () => {
    delete process.env.SCAFFOLD_DATA_DIR;
    const root = rootFor(sqliteFile);
    const first = docsRoot(root);
    expect(docsRoot(root)).toBe(first);
    expect(docsRoot(root).blobs).toBe(first.blobs);
    expect(docsRoot(rootFor(sqliteFile)).blobs).not.toBe(first.blobs);
    expect(first.db).toBe(root.db);
  });

  it("picks the store from the database: files next to SQLite, memory for :memory:", () => {
    delete process.env.SCAFFOLD_DATA_DIR;
    const fs = docsRoot(rootFor(sqliteFile)).blobs;
    expect(fs).toBeInstanceOf(FsBlobStore);
    expect((fs as FsBlobStore).root).toBe(join(resolve("/srv/scaffold"), "blobs"));
    expect(docsRoot(rootFor(memory)).blobs).toBeInstanceOf(MemoryBlobStore);
    process.env.SCAFFOLD_DATA_DIR = join(tmpdir(), "elsewhere");
    expect((docsRoot(rootFor(postgres)).blobs as FsBlobStore).root).toBe(join(tmpdir(), "elsewhere", "blobs"));
  });

  it("opens on Postgres without SCAFFOLD_DATA_DIR, failing only when files are used", async () => {
    delete process.env.SCAFFOLD_DATA_DIR;
    const { blobs } = docsRoot(rootFor(postgres));
    for (const call of [blobs.has(sha("x")), blobs.get(sha("x")), blobs.put(sha("x"), chunked(bytesOf("x")))]) {
      const err = await call.then(
        () => null,
        (e) => e,
      );
      expect(err).toBeInstanceOf(ScaffoldError);
      expect(err.code).toBe("VALIDATION");
      expect(err.message).toContain("SCAFFOLD_DATA_DIR");
    }
  });

  it("is what the docs module's scopes are built on", async () => {
    // Opening with the module works on an in-memory database (its files stay in memory).
    const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: "sqlite::memory:", actor: { id: "elly", kind: "human" } });
    try {
      expect(await svc.services.collections.listCollections()).toEqual([]);
    } finally {
      await svc.close();
    }
  });
});

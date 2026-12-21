// DOCS-3: where Docs keeps its files, and the store each opened database gets.
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Scaffold, ScaffoldError, defaultIdGenerator, systemClock, type Root } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_DATA_DIR, FsBlobStore, docsModule, docsRoot, resolveDataDir } from "../src/index.js";
import { chunked, bytesOf, sha } from "./blob-store.contract.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

const postgres = { driver: "postgres", connectionString: "postgres://u:secret@db/x" } as const;

describe("resolveDataDir", () => {
  it("defaults to ~/.scaffold/data (instance.md §1)", () => {
    expect(resolveDataDir({})).toBe(join(homedir(), ".scaffold", "data"));
    expect(resolveDataDir({ SCAFFOLD_DATA_DIR: "  " })).toBe(DEFAULT_DATA_DIR);
  });

  it("uses SCAFFOLD_DATA_DIR when set, expanding ~", () => {
    expect(resolveDataDir({ SCAFFOLD_DATA_DIR: " /var/files " })).toBe(resolve("/var/files"));
    expect(resolveDataDir({ SCAFFOLD_DATA_DIR: "~/files" })).toBe(join(homedir(), "files"));
    // A deployment default (SCAFFOLD_DEFAULT_) comes last, like every other variable; the image sets /data.
    expect(resolveDataDir({ SCAFFOLD_DEFAULT_DATA_DIR: "/data" })).toBe(resolve("/data"));
    expect(resolveDataDir({ SCAFFOLD_DEFAULT_DATA_DIR: "/data", SCAFFOLD_DATA_DIR: "/mine" })).toBe(resolve("/mine"));
  });

  it("expands only ~ and ~/, refusing ~name with a hint", () => {
    expect(resolveDataDir({ SCAFFOLD_DATA_DIR: "~" })).toBe(homedir());
    expect(resolveDataDir({ SCAFFOLD_DATA_DIR: "~/a/b" })).toBe(join(homedir(), "a", "b"));
    let err: any;
    try {
      resolveDataDir({ SCAFFOLD_DATA_DIR: "~alice/files" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ScaffoldError);
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain("~alice/files");
    expect(err.hint).toContain("SCAFFOLD_DATA_DIR");
  });
});

describe("docsRoot", () => {
  // docsRoot reads the process environment: start every test from none of the data dir's names
  // (the image or a developer's shell may set them) and put them back afterwards.
  const NAMES = ["SCAFFOLD_DATA_DIR", "TASKER_DATA_DIR", "SCAFFOLD_DEFAULT_DATA_DIR"];
  const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));
  beforeEach(() => {
    for (const n of NAMES) delete process.env[n];
  });
  afterEach(() => {
    for (const n of NAMES) {
      if (saved[n] === undefined) delete process.env[n];
      else process.env[n] = saved[n];
    }
  });
  const rootFor = (database: Root["database"]): Root => ({ db: {} as Root["db"], location: "test", database, clock: systemClock, ids: defaultIdGenerator });

  it("creates the store once per opened database, not per scope", () => {
    process.env.SCAFFOLD_DATA_DIR = join(tmpdir(), "elsewhere");
    const root = rootFor(postgres);
    const first = docsRoot(root);
    expect(docsRoot(root)).toBe(first);
    expect(docsRoot(root).blobs).toBe(first.blobs);
    expect(docsRoot(rootFor(postgres)).blobs).not.toBe(first.blobs);
    expect(first.db).toBe(root.db);
  });

  it("keeps files in the data dir, ~/.scaffold/data by default", () => {
    expect((docsRoot(rootFor(postgres)).blobs as FsBlobStore).root).toBe(join(DEFAULT_DATA_DIR, "blobs"));
    process.env.SCAFFOLD_DATA_DIR = join(tmpdir(), "elsewhere");
    expect((docsRoot(rootFor(postgres)).blobs as FsBlobStore).root).toBe(join(tmpdir(), "elsewhere", "blobs"));
  });

  it("opens with a refused SCAFFOLD_DATA_DIR, failing only when files are used", async () => {
    process.env.SCAFFOLD_DATA_DIR = "~alice/files";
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
    const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: await testDatabaseUrl(), actor: { id: "elly", kind: "human" } });
    try {
      expect(await svc.services.collections.listCollections()).toEqual([]);
    } finally {
      await svc.close();
    }
  });
});

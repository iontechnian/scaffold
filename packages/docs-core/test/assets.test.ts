// DOCS-4: assets (text and streams), their content, asset:// links, the AssetPort and file docs, on
// in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL, with a temporary data dir for the files).
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Scaffold, ScaffoldError, systemClock } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DocsAssetPort, docsModule, MAX_INLINE_TEXT_BYTES } from "../src/index.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";
import { chunks, jpeg, png, readAll, text } from "./fixtures/files.js";

// Postgres has no SQLite file to keep files next to, so give it a data dir (docs.md §3).
let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-assets-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  return svc;
}

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ScaffoldError);
  expect(err.code).toBe(code);
  expect(err.hint).toBeTruthy();
  return err as ScaffoldError;
}

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

describe("assets", () => {
  it("stores small text inline, with the media type from the filename, and logs it under its link", async () => {
    const svc = await open();
    const log = await svc.services.assets.createFromText({ text: "ok 1 - passes\nnot ok 2 - fails\n", filename: "logs/test-run.log", title: "Test run" });
    expect(log).toMatchObject({
      uri: `asset://${log.id}`,
      media_type: "text/plain",
      size_bytes: 31,
      sha256: sha256("ok 1 - passes\nnot ok 2 - fails\n"),
      filename: "test-run.log",
      title: "Test run",
      width: null,
      height: null,
      status: "ready",
      content_url: `/api/assets/${log.id}/content`,
      created_by: "elly",
    });
    expect(log.id).toMatch(/^ast_/);
    expect(await svc.services.assets.getAsset(log.uri)).toEqual(log);
    expect(await svc.services.assets.getAsset(log.id)).toEqual(log);
    const { entries } = await svc.services.activity.getActivity({ subject: log.uri });
    expect(entries.map((e) => [e.action, e.subject, e.summary])).toEqual([["asset_created", log.uri, "elly added test-run.log (text/plain, 31 bytes)"]]);
    expect((await svc.services.activity.getActivity({ subject: "asset://" })).entries).toHaveLength(1);

    const md = await svc.services.assets.createFromText({ text: "# Notes", filename: "notes.md" });
    expect(md.media_type).toBe("text/markdown");
    const json = await svc.services.assets.createFromText({ text: '{"a":1}', filename: "result", media_type: "application/json" });
    expect(json.media_type).toBe("application/json");
  });

  it("refuses binary types, invalid JSON, oversized text and unusable filenames inline", async () => {
    const svc = await open();
    expect((await rejects(svc.services.assets.createFromText({ text: "x", filename: "shot.png" }), "VALIDATION")).hint).toContain("text/plain");
    await rejects(svc.services.assets.createFromText({ text: "x", filename: "a.txt", media_type: "text/html" }), "VALIDATION");
    await rejects(svc.services.assets.createFromText({ text: "{oops", filename: "a.json" }), "VALIDATION");
    await rejects(svc.services.assets.createFromText({ text: "x", filename: "archive.zip" }), "VALIDATION");
    await rejects(svc.services.assets.createFromText({ text: "a\u0000b", filename: "a.txt" }), "VALIDATION");
    await rejects(svc.services.assets.createFromText({ text: "é".repeat(MAX_INLINE_TEXT_BYTES / 2 + 1), filename: "big.txt" }), "VALIDATION");
    await svc.services.assets.createFromText({ text: "é".repeat(MAX_INLINE_TEXT_BYTES / 2), filename: "just-fits.txt" });
    for (const filename of ["dir/", "..", "a\nb.txt"]) await rejects(svc.services.assets.createFromText({ text: "x", filename }), "VALIDATION");
    expect((await svc.services.activity.getActivity({ subject: "asset://" })).entries).toHaveLength(1);
  });

  it("stores streams once per hash, with image dimensions, and checks their type", async () => {
    const svc = await open();
    const image = png(1280, 720);
    const a = await svc.services.assets.createFromStream({ filename: "before.png", media_type: "image/png", title: "Before" }, chunks(image, 7));
    expect(a).toMatchObject({ media_type: "image/png", width: 1280, height: 720, size_bytes: image.length, sha256: sha256(image), title: "Before" });
    const b = await svc.services.assets.createFromStream({ filename: "copy.png" }, chunks(image));
    expect(b.id).not.toBe(a.id);
    expect(b.sha256).toBe(a.sha256);
    const err = await rejects(svc.services.assets.createFromStream({ filename: "shot.jpg" }, chunks(image)), "VALIDATION");
    expect(err.hint).toContain('"image/png"');
    expect((await svc.services.assets.createFromStream({ filename: "photo.jpeg" }, chunks(jpeg(800, 600)))).width).toBe(800);
    const huge = await svc.services.assets.createFromStream({ filename: "crafted.png" }, chunks(png(2 ** 32 - 1, 2 ** 32 - 1)));
    expect([huge.width, huge.height]).toEqual([null, null]);
  });

  it("checks that text types are text throughout, not only in the sniffed head", async () => {
    const svc = await open();
    const start = text("a".repeat(70 * 1024));
    const withNul = Uint8Array.from([...start, 0x61, 0x00, 0x62]);
    let err = await rejects(svc.services.assets.createFromStream({ filename: "run.log" }, chunks(withNul, 4096)), "VALIDATION");
    expect(err.message).toContain("isn't text throughout");
    const badUtf8 = Uint8Array.from([...start, 0xc3, 0x28]);
    await rejects(svc.services.assets.createFromStream({ filename: "run.log" }, chunks(badUtf8, 4096)), "VALIDATION");
    const cutOff = Uint8Array.from([...start, 0xc3]);
    err = await rejects(svc.services.assets.createFromStream({ filename: "run.md" }, chunks(cutOff, 4096)), "VALIDATION");
    // A multi-byte character split across chunks is fine.
    const split = text(`${"a".repeat(4095)}é and more`);
    expect((await svc.services.assets.createFromStream({ filename: "ok.txt" }, chunks(split, 4096))).size_bytes).toBe(split.length);
    expect((await svc.services.activity.getActivity({ subject: "asset://" })).entries).toHaveLength(1);
  });

  it("refuses a stream over SCAFFOLD_MAX_UPLOAD_MB, and spools large ones through a file", async () => {
    const svc = await open();
    vi.stubEnv("SCAFFOLD_MAX_UPLOAD_MB", "0.01");
    try {
      const err = await rejects(svc.services.assets.createFromStream({ filename: "big.txt" }, chunks(text("x".repeat(20_000)))), "VALIDATION");
      expect(err.message).toContain("larger than 10 KB");
    } finally {
      vi.stubEnv("SCAFFOLD_MAX_UPLOAD_MB", undefined as unknown as string);
    }
    // Over the 4 MB held in memory, so the content goes through a temporary file before the store.
    const big = new Uint8Array(5 * 1024 * 1024 + 3).fill(0x61);
    const asset = await svc.services.assets.createFromStream({ filename: "big.log" }, chunks(big, 64 * 1024));
    expect([asset.size_bytes, asset.sha256]).toEqual([big.length, sha256(big)]);
    const { body } = await svc.services.assets.openContent(asset.id);
    expect(sha256(await readAll(body))).toBe(asset.sha256);
  });

  it("serves content whole or by range", async () => {
    const svc = await open();
    const asset = await svc.services.assets.createFromText({ text: "0123456789", filename: "digits.txt" });
    const read = async (range?: { start: number; end?: number }) => new TextDecoder().decode(await readAll((await svc.services.assets.openContent(asset.uri, range)).body));
    expect(await read()).toBe("0123456789");
    expect(await read({ start: 2, end: 4 })).toBe("234");
    expect(await read({ start: 7 })).toBe("789");
    expect(await read({ start: 8, end: 100 })).toBe("89");
    expect((await svc.services.assets.getReadyAsset(asset.id)).size_bytes).toBe(10);
    await rejects(svc.services.assets.openContent("ast_missing"), "NOT_FOUND");
    await rejects(svc.services.assets.getAsset("doc://arch/x"), "VALIDATION");
  });

  it("reads several assets at once, in the order asked, leaving out ones that don't exist", async () => {
    const svc = await open();
    const a = await svc.services.assets.createFromText({ text: "a", filename: "a.txt" });
    const b = await svc.services.assets.createFromText({ text: "b", filename: "b.txt" });
    const { assets } = await svc.services.assets.getAssets({ assets: [b.uri, a.id, "ast_missing", b.id] });
    expect(assets.map((x) => x.id)).toEqual([b.id, a.id]);
    expect(assets[0]).toEqual(await svc.services.assets.getAsset(b.id));
    await rejects(svc.services.assets.getAssets({ assets: ["doc://x/y"] }), "VALIDATION");
  });

  it("answers pending assets with CONFLICT", async () => {
    const svc = await open();
    // Pending assets come from uploads (DOCS-6); insert one directly until then.
    await svc.db.insertInto("assets").values({ id: "ast_pending1", sha256: null, size_bytes: null, media_type: "image/png", filename: "a.png", title: null, width: null, height: null, duration_ms: null, status: "pending", created_by: "elly", created_at: new Date().toISOString() }).execute();
    expect((await svc.services.assets.getAsset("ast_pending1")).status).toBe("pending");
    await rejects(svc.services.assets.openContent("ast_pending1"), "CONFLICT");
  });
});

describe("asset links and the AssetPort", () => {
  it("describes and normalizes asset:// links through the link registry", async () => {
    const svc = await open();
    const titled = await svc.services.assets.createFromText({ text: "x", filename: "a.txt", title: "Run A" });
    const plain = await svc.services.assets.createFromText({ text: "y", filename: "b.txt" });
    const described = await svc.services.links.describe([titled.uri, plain.uri, "asset://ast_missing"]);
    expect(described.get(titled.uri)).toMatchObject({ exists: true, kind: "asset", title: "Run A", stable: titled.uri, readable: titled.uri });
    expect(described.get(plain.uri)).toMatchObject({ exists: true, title: "b.txt" });
    expect(described.get("asset://ast_missing")).toMatchObject({ exists: false });
    expect((await svc.services.links.normalize([titled.uri], "stable")).get(titled.uri)).toBe(titled.uri);
    await rejects(svc.services.links.normalize(["asset://ast_missing"], "stable"), "NOT_FOUND");
    for (const bad of ["asset://nope", "asset://ast_x#frag", "asset://AST_X"]) await rejects(svc.services.links.describe([bad]), "VALIDATION");
  });

  it("gives Tasker asset info through the AssetPort, null for missing assets", async () => {
    const svc = await open();
    const asset = await svc.services.assets.createFromStream({ filename: "shot.png" }, chunks(png(10, 20)));
    const port = new DocsAssetPort(systemClock);
    const db = svc.db;
    const info = await port.describe(db, [asset.uri, "asset://ast_missing"]);
    expect(info.get(asset.uri)).toEqual({
      uri: asset.uri,
      media_type: "image/png",
      size_bytes: asset.size_bytes,
      filename: "shot.png",
      title: null,
      width: 10,
      height: 20,
      status: "ready",
      content_url: asset.content_url,
    });
    expect(info.get("asset://ast_missing")).toBeNull();
    await rejects(port.describe(db, ["ast_bare"]), "VALIDATION");
  });
});

describe("file docs", () => {
  it("places an asset in a collection's tree, and get_doc returns its metadata", async () => {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    const asset = await svc.services.assets.createFromStream({ filename: "diagram.png", title: "System" }, chunks(png(640, 480)));
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview" });
    const file = await svc.services.docs.createDoc({ collection: "arch", title: "System diagram", asset: asset.uri, parent: "overview" });
    expect(file).toMatchObject({ kind: "file", viewer: "file", slug: "system-diagram", parent: "doc://arch/overview", asset });
    expect(file).not.toHaveProperty("content");
    expect(await svc.services.docs.getDoc(file.uri)).toEqual(file);
    const explicit = await svc.services.docs.createDoc({ collection: "arch", title: "Again", kind: "FILE", asset: asset.id });
    expect(explicit.asset).toEqual(asset);
    const tree = await svc.services.docs.listTree({ collection: "arch" });
    expect(tree.docs.map((d) => [d.slug, d.kind, d.children.map((c) => c.kind)])).toEqual([
      ["overview", "markdown", ["file"]],
      ["again", "file", []],
    ]);
    expect(page.asset).toBeUndefined();
    // A file doc has no content of its own, but can be renamed, moved and archived.
    await rejects(svc.services.docs.updateDoc({ doc: file.uri, content: "x" }), "VALIDATION");
    await rejects(svc.services.docs.updateDoc({ doc: file.uri, append: "x" }), "VALIDATION");
    expect((await svc.services.docs.updateDoc({ doc: file.uri, title: "Diagram", parent: null })).asset).toEqual(asset);
  });

  it("keeps a file doc readable and archivable when its asset row is gone", async () => {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    const asset = await svc.services.assets.createFromText({ text: "x", filename: "a.txt" });
    const file = await svc.services.docs.createDoc({ collection: "arch", title: "Gone", asset: asset.uri });
    await svc.db.deleteFrom("assets").where("id", "=", asset.id).execute();
    expect((await svc.services.docs.getDoc(file.uri)).asset).toBeNull();
    expect(await svc.services.docs.updateDoc({ doc: file.uri, archived: true })).toMatchObject({ archived: true, asset: null });
  });

  it("requires an existing asset for file docs and refuses one elsewhere", async () => {
    const svc = await open();
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    const asset = await svc.services.assets.createFromText({ text: "x", filename: "a.txt" });
    expect((await rejects(svc.services.docs.createDoc({ collection: "arch", title: "F", kind: "file" }), "VALIDATION")).hint).toContain("create_asset");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "F", kind: "markdown", asset: asset.uri }), "VALIDATION");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "F", asset: "asset://ast_missing" }), "NOT_FOUND");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "F", asset: asset.uri, content: "x" }), "VALIDATION");
    await rejects(svc.services.docs.createDoc({ collection: "arch", title: "F", asset: "doc://arch/x" }), "VALIDATION");
    expect((await svc.services.docs.listTree({ collection: "arch" })).docs).toEqual([]);
  });
});

// DOCS-6: one-time upload URLs (request, PUT, single use, expiry) and local files by path, on
// in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL, with a temporary data dir for the files).
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Scaffold, ScaffoldError, systemClock } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DocsAssetPort, docsModule, publicBaseUrl, uploadCommand } from "../src/index.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";
import { chunks, png, readAll, text } from "./fixtures/files.js";

let dataDir: string | null = null;
const scratch = mkdtempSync(join(tmpdir(), "scaffold-uploads-files-"));
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-uploads-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  rmSync(scratch, { recursive: true, force: true });
});

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  if (dataDir) vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  return svc;
}
type Svc = Awaited<ReturnType<typeof open>>;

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

const ORIGIN = "http://127.0.0.1:4317";
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
/** The id and secret of an upload URL. */
const parts = (url: string) => {
  const u = new URL(url);
  return { id: u.pathname.split("/").pop()!, secret: u.searchParams.get("t")! };
};
/** The PUT the HTTP route makes, as the server's base handle (no bearer token). */
const put = (svc: Svc, url: string, body: Uint8Array) => svc.services.uploads.complete(parts(url).id, parts(url).secret, chunks(body), { contentLength: body.length });

describe("upload URLs", () => {
  it("requests several uploads at once: pending assets, one-time URLs and curl commands", async () => {
    const svc = await open();
    const res = await svc.services.uploads.requestUploads(
      { files: [{ filename: "shot-before.png", media_type: "image/png", title: "Before" }, { filename: "my shot.png" }, { filename: "run.log", size_bytes: 12 }] },
      ORIGIN,
    );
    expect(res.uploads).toHaveLength(3);
    expect(res.max_bytes).toBe(100 * 1024 * 1024);
    expect(Date.parse(res.expires_at) - Date.now()).toBeGreaterThan(14 * 60_000);
    const [before, spaced, log] = res.uploads;
    expect(before).toMatchObject({ filename: "shot-before.png", media_type: "image/png" });
    expect(before!.uri).toMatch(/^asset:\/\/ast_/);
    expect(before!.upload_url).toMatch(/^http:\/\/127\.0\.0\.1:4317\/api\/uploads\/upl_[0-9a-z]+\?t=[A-Za-z0-9_-]{43}$/);
    expect(before!.command).toBe(`curl -sS --fail-with-body -X PUT --data-binary @shot-before.png -H 'Content-Type: image/png' '${before!.upload_url}'`);
    expect(spaced!.command).toContain("--data-binary @'my shot.png' ");
    expect(log!.media_type).toBe("text/plain");

    const asset = await svc.services.assets.getAsset(before!.uri);
    expect(asset).toMatchObject({ status: "pending", sha256: null, size_bytes: null, title: "Before", created_by: "elly" });
    await rejects(svc.services.assets.openContent(before!.uri), "CONFLICT");
    const { entries } = await svc.services.activity.getActivity({ subject: "asset://" });
    expect(entries.map((e) => e.summary)).toEqual(["elly requested an upload of shot-before.png (image/png)", "elly requested an upload of my shot.png (image/png)", "elly requested an upload of run.log (text/plain)"]);
  });

  it("stores the PUT's bytes, fills in size, hash and dimensions, and logs it as the requester", async () => {
    const svc = await open();
    await svc.services.actors.registerAgent({ id: "tester", display_name: "Tester" });
    const persona = await svc.actingAs("tester");
    const { uploads } = await persona.services.uploads.requestUploads({ files: [{ filename: "shot.png" }] }, ORIGIN);
    const bytes = png(640, 480);
    const done = await put(svc, uploads[0]!.upload_url, bytes);
    expect(done).toMatchObject({ uri: uploads[0]!.uri, status: "ready", size_bytes: bytes.length, sha256: sha256(bytes), width: 640, height: 480, created_by: "tester" });
    expect(await readAll((await svc.services.assets.openContent(done.uri)).body)).toEqual(bytes);
    const { entries } = await svc.services.activity.getActivity({ subject: done.uri });
    expect(entries.map((e) => [e.action, e.actor, e.via, e.summary])).toEqual([
      ["asset_created", "tester", "elly", "Tester requested an upload of shot.png (image/png)"],
      ["asset_uploaded", "tester", "elly", `Tester uploaded shot.png (image/png, ${bytes.length} bytes)`],
    ]);
    // The port sees it ready too.
    expect((await new DocsAssetPort(systemClock).describe(svc.db, [done.uri])).get(done.uri)).toMatchObject({ status: "ready", width: 640 });
  });

  it("works once; a wrong secret or id is NOT_FOUND", async () => {
    const svc = await open();
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "a.txt" }] }, ORIGIN);
    const { id, secret } = parts(uploads[0]!.upload_url);
    await rejects(svc.services.uploads.complete(id, "nope", chunks(text("x"))), "NOT_FOUND");
    await rejects(svc.services.uploads.complete(id, "", chunks(text("x"))), "NOT_FOUND");
    await rejects(svc.services.uploads.complete("upl_doesnotexist", secret, chunks(text("x"))), "NOT_FOUND");
    await rejects(svc.services.uploads.complete("../etc", secret, chunks(text("x"))), "NOT_FOUND");
    await put(svc, uploads[0]!.upload_url, text("first"));
    const again = await rejects(put(svc, uploads[0]!.upload_url, text("second")), "CONFLICT");
    expect(again.message).toContain(uploads[0]!.uri);
    expect(await readAll((await svc.services.assets.openContent(uploads[0]!.uri)).body)).toEqual(text("first"));
    expect((await svc.services.activity.getActivity({ subject: uploads[0]!.uri })).entries.map((e) => e.action)).toEqual(["asset_created", "asset_uploaded"]);
  });

  it("refuses content of another type or over the limit, and keeps the URL usable after a failed PUT", async () => {
    const svc = await open();
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "shot.png" }] }, ORIGIN);
    const wrong = await rejects(put(svc, uploads[0]!.upload_url, text("not a png")), "VALIDATION");
    expect(wrong.details).toMatchObject({ detected: "text" });
    await rejects(svc.services.uploads.complete(parts(uploads[0]!.upload_url).id, parts(uploads[0]!.upload_url).secret, chunks(png(1, 1)), { contentLength: 1e12 }), "VALIDATION");
    expect((await svc.services.assets.getAsset(uploads[0]!.uri)).status).toBe("pending");
    expect((await put(svc, uploads[0]!.upload_url, png(2, 2))).status).toBe("ready");
  });

  it("checks the size limit when requested and while streaming", async () => {
    const svc = await open();
    vi.stubEnv("SCAFFOLD_MAX_UPLOAD_MB", "0.001"); // 1048 bytes
    await rejects(svc.services.uploads.requestUploads({ files: [{ filename: "big.png", size_bytes: 5000 }] }, ORIGIN), "VALIDATION");
    const { uploads, max_bytes } = await svc.services.uploads.requestUploads({ files: [{ filename: "big.txt" }] }, ORIGIN);
    expect(max_bytes).toBe(1048);
    const big = text("x".repeat(2000));
    // No Content-Length (chunked): refused once the stream passes the limit.
    await rejects(svc.services.uploads.complete(parts(uploads[0]!.upload_url).id, parts(uploads[0]!.upload_url).secret, chunks(big)), "VALIDATION");
    expect((await svc.services.assets.getAsset(uploads[0]!.uri)).status).toBe("pending");
  });

  it("refuses an expired URL and marks its asset failed when read", async () => {
    const svc = await open();
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "late.png" }, { filename: "done.png" }] }, ORIGIN);
    await put(svc, uploads[1]!.upload_url, png(1, 1));
    await svc.db.updateTable("uploads").set({ expires_at: "2000-01-01T00:00:00.000Z" }).execute();
    const err = await rejects(put(svc, uploads[0]!.upload_url, png(1, 1)), "CONFLICT");
    expect(err.message).toContain("expired");
    expect(err.hint).toContain("request_upload");
    expect((await svc.services.assets.getAsset(uploads[0]!.uri)).status).toBe("failed");
    expect((await svc.services.assets.getAsset(uploads[1]!.uri)).status).toBe("ready"); // completed uploads never fail
    // Logged once, as the requester, however often it is read.
    await svc.services.assets.getAsset(uploads[0]!.uri);
    const { entries } = await svc.services.activity.getActivity({ subject: uploads[0]!.uri });
    expect(entries.map((e) => [e.action, e.actor])).toEqual([["asset_created", "elly"], ["asset_upload_expired", "elly"]]);
    expect(entries[1]!.summary).toMatch(/^The upload URL for late\.png expired unused \(requested by elly at .+\); the asset has no content$/);
    const content = await rejects(svc.services.assets.openContent(uploads[0]!.uri), "CONFLICT");
    expect(content.message).toContain("expired");
  });

  it("reports expired pending assets as failed through the AssetPort, by its clock, without writing", async () => {
    const svc = await open();
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "late.png" }] }, ORIGIN);
    const uri = uploads[0]!.uri;
    const later = { now: () => new Date(Date.now() + 16 * 60_000).toISOString() };
    expect((await new DocsAssetPort(systemClock).describe(svc.db, [uri])).get(uri)?.status).toBe("pending");
    expect((await new DocsAssetPort(later).describe(svc.db, [uri])).get(uri)?.status).toBe("failed");
    const row = await svc.db.selectFrom("assets").select("status").where("id", "=", uri.slice(8)).executeTakeFirstOrThrow();
    expect(row.status).toBe("pending");
  });

  it("settles from what the update changed: an upload completed meanwhile stays ready and logs no expiry", async () => {
    const svc = await open();
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "race.png" }] }, ORIGIN);
    const uri = uploads[0]!.uri;
    await svc.db.updateTable("uploads").set({ expires_at: "2000-01-01T00:00:00.000Z" }).execute();
    // As if the PUT committed between the settler's select and its update: the asset is ready, its
    // upload row not yet marked complete.
    await svc.db.updateTable("assets").set({ status: "ready", sha256: "0".repeat(64), size_bytes: 1 }).where("id", "=", uri.slice(8)).execute();
    const pendingRow = { ...(await svc.db.selectFrom("assets").selectAll().where("id", "=", uri.slice(8)).executeTakeFirstOrThrow()), status: "pending" as const };
    const { UploadExpiry } = await import("../src/entities/upload/upload-expiry.js");
    const { UploadRepository } = await import("../src/entities/upload/upload.repository.js");
    const expiry = new UploadExpiry(new UploadRepository(), () => {
      throw new Error("nothing should be logged");
    }, systemClock);
    const [settled] = await expiry.settle(svc.db as never, [pendingRow]);
    expect(settled!.status).toBe("ready");
    expect((await svc.services.activity.getActivity({ subject: uri })).entries.map((e) => e.action)).toEqual(["asset_created"]);
  });

  it("uses SCAFFOLD_PUBLIC_URL when set, and needs an address over stdio", async () => {
    const svc = await open();
    await rejects(svc.services.uploads.requestUploads({ files: [{ filename: "a.png" }] }, null), "VALIDATION");
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "https://scaffold.example.com/");
    const { uploads } = await svc.services.uploads.requestUploads({ files: [{ filename: "a.png" }] }, null);
    expect(uploads[0]!.upload_url.startsWith("https://scaffold.example.com/api/uploads/upl_")).toBe(true);
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "ftp://x");
    expect(() => publicBaseUrl(ORIGIN)).toThrow(/http/);
    for (const bad of ["https://h/?x=1", "https://h/#frag", "https://u:p@h/"]) {
      vi.stubEnv("SCAFFOLD_PUBLIC_URL", bad);
      expect(() => publicBaseUrl(ORIGIN)).toThrow(/query, fragment or credentials/);
    }
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "https://example.com/scaffold/");
    expect(publicBaseUrl(null)).toBe("https://example.com/scaffold");
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "");
    // A request origin is rebuilt from its parsed parts.
    expect(publicBaseUrl("http://127.0.0.1:4317")).toBe("http://127.0.0.1:4317");
    expect(() => publicBaseUrl("javascript:alert(1)")).toThrow(/http/);
    // Nothing half-made when a request is refused.
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "");
    await rejects(svc.services.uploads.requestUploads({ files: [{ filename: "ok.png" }, { filename: "bad.exe" }] }, ORIGIN), "VALIDATION");
    expect(await svc.db.selectFrom("uploads").select("id").execute()).toHaveLength(1);
  });

  it("quotes filenames for the shell", () => {
    expect(uploadCommand("it's here.png", "image/png", "http://h/u")).toBe(`curl -sS --fail-with-body -X PUT --data-binary @'it'\\''s here.png' -H 'Content-Type: image/png' http://h/u`);
    // A name that would read stdin, or look like an option.
    expect(uploadCommand("-", "text/plain", "http://h/u")).toContain("--data-binary @./- ");
    expect(uploadCommand("-rf.txt", "text/plain", "http://h/u")).toContain("--data-binary @./-rf.txt ");
    // The URL is single-quoted, so nothing in it reaches the shell.
    expect(uploadCommand("a.png", "image/png", "http://h/u?t=x$(id)`id`")).toMatch(/ 'http:\/\/h\/u\?t=x\$\(id\)`id`'$/);
  });
});

describe("local files (upload_file)", () => {
  it("stores a file by path, with its type from the extension", async () => {
    const svc = await open();
    const path = join(scratch, "local.png");
    writeFileSync(path, png(3, 4));
    const asset = await svc.services.assets.createFromFile({ path, title: "Local" });
    expect(asset).toMatchObject({ filename: "local.png", media_type: "image/png", status: "ready", width: 3, height: 4, title: "Local" });
    expect(await readAll((await svc.services.assets.openContent(asset.uri)).body)).toEqual(png(3, 4));
  });

  it("refuses missing paths, directories, oversized files and mismatched content", async () => {
    const svc = await open();
    await rejects(svc.services.assets.createFromFile({ path: join(scratch, "missing.png") }), "NOT_FOUND");
    mkdirSync(join(scratch, "dir.png"), { recursive: true });
    await rejects(svc.services.assets.createFromFile({ path: join(scratch, "dir.png") }), "VALIDATION");
    const fake = join(scratch, "fake.png");
    writeFileSync(fake, "hello");
    await rejects(svc.services.assets.createFromFile({ path: fake }), "VALIDATION");
    vi.stubEnv("SCAFFOLD_MAX_UPLOAD_MB", "0.001");
    const big = join(scratch, "big.txt");
    writeFileSync(big, "x".repeat(5000));
    await rejects(svc.services.assets.createFromFile({ path: big }), "VALIDATION");
  });
});

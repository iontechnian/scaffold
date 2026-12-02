// DOCS-4: asset metadata and content over HTTP: ETag, caching, ranges and SVG's CSP.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import { requestedRange, SVG_CSP } from "../src/asset-content.js";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-asset-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let app: Hono<Env>;
let drop: () => Promise<void>;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), err.code === "NOT_FOUND" ? 404 : err.code === "CONFLICT" ? 409 : 400);
    return c.json({ error: String(err) }, 500);
  });
  registerApiRoutes(app);
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const get = (path: string, headers: Record<string, string> = {}) => app.request(path, { headers });

describe("asset routes", () => {
  it("creates text assets and serves their metadata and bytes with ETag and cache headers", async () => {
    const created = await app.request("/api/assets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "0123456789", filename: "digits.txt" }) });
    expect(created.status).toBe(201);
    const asset = (await created.json()) as any;
    expect((await (await get(`/api/assets/${asset.id}`)).json()) as any).toEqual(asset);

    const res = await get(asset.content_url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("0123456789");
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "text/plain; charset=utf-8",
      "content-length": "10",
      etag: `"${asset.sha256}"`,
      "cache-control": "private, max-age=31536000, immutable",
      "accept-ranges": "bytes",
      "x-content-type-options": "nosniff",
      "content-disposition": `inline; filename="digits.txt"; filename*=UTF-8''digits.txt`,
    });
    expect(res.headers.get("content-security-policy")).toBeNull();
    const cached = await get(asset.content_url, { "If-None-Match": `W/"x", "${asset.sha256}"` });
    expect([cached.status, await cached.text()]).toEqual([304, ""]);
  });

  it("serves byte ranges and refuses unsatisfiable ones", async () => {
    const asset = await svc.services.assets.createFromText({ text: "0123456789", filename: "digits.txt" });
    const range = async (value: string, extra: Record<string, string> = {}) => {
      const res = await get(asset.content_url, { Range: value, ...extra });
      return [res.status, res.headers.get("content-range"), res.headers.get("content-length"), await res.text()];
    };
    expect(await range("bytes=2-4")).toEqual([206, "bytes 2-4/10", "3", "234"]);
    expect(await range("bytes=7-")).toEqual([206, "bytes 7-9/10", "3", "789"]);
    expect(await range("bytes=-3")).toEqual([206, "bytes 7-9/10", "3", "789"]);
    expect(await range("bytes=8-100")).toEqual([206, "bytes 8-9/10", "2", "89"]);
    expect(await range("bytes=10-")).toEqual([416, "bytes */10", null, ""]);
    expect(await range("bytes=0-1,4-5")).toEqual([200, null, "10", "0123456789"]);
    expect(await range("bytes=2-4", { "If-Range": '"stale"' })).toEqual([200, null, "10", "0123456789"]);
    expect(await range("bytes=2-4", { "If-Range": `"${asset.sha256}"` })).toEqual([206, "bytes 2-4/10", "3", "234"]);
  });

  it("answers HEAD with the headers without opening the content", async () => {
    const asset = await svc.services.assets.createFromText({ text: "0123456789", filename: "digits.txt" });
    const open = vi.spyOn(svc.services.assets, "openContent");
    const whole = await app.request(asset.content_url, { method: "HEAD" });
    expect([whole.status, whole.headers.get("content-length"), whole.headers.get("etag"), await whole.text()]).toEqual([200, "10", `"${asset.sha256}"`, ""]);
    const part = await app.request(asset.content_url, { method: "HEAD", headers: { Range: "bytes=2-4" } });
    expect([part.status, part.headers.get("content-length"), part.headers.get("content-range")]).toEqual([206, "3", "bytes 2-4/10"]);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("cancels the content stream when the client goes away", async () => {
    const asset = await svc.services.assets.createFromText({ text: "0123456789", filename: "digits.txt" });
    const real = svc.services.assets.openContent.bind(svc.services.assets);
    let cancelled = false;
    const spy = vi.spyOn(svc.services.assets, "openContent").mockImplementation(async (ref, range) => {
      const content = await real(ref, range);
      const reader = content.body.getReader();
      const body = new (content.body.constructor as typeof ReadableStream)<Uint8Array>({
        pull: async (ctrl) => {
          const { done, value } = await reader.read();
          if (done) ctrl.close();
          else ctrl.enqueue(value);
        },
        cancel: () => {
          cancelled = true;
          return reader.cancel();
        },
      });
      return { ...content, body } as typeof content;
    });
    const abort = new AbortController();
    const res = await app.request(new Request(`http://localhost${asset.content_url}`, { signal: abort.signal }));
    expect(res.status).toBe(200);
    abort.abort();
    await vi.waitFor(() => expect(cancelled).toBe(true));
    spy.mockRestore();
  });

  it("serves SVG with a restrictive CSP, as a download unless loaded as an image", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const asset = await svc.services.assets.createFromStream({ filename: "logo.svg" }, (async function* () {
      yield new TextEncoder().encode(svg);
    })());
    const direct = await get(asset.content_url);
    expect(direct.headers.get("content-type")).toBe("image/svg+xml");
    expect(direct.headers.get("content-security-policy")).toBe(SVG_CSP);
    expect(direct.headers.get("content-disposition")).toMatch(/^attachment;/);
    const img = await get(asset.content_url, { "Sec-Fetch-Dest": "image" });
    expect(img.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(img.headers.get("content-security-policy")).toBe(SVG_CSP);
  });

  it("answers unknown, malformed and pending assets with their errors", async () => {
    expect((await get("/api/assets/ast_missing")).status).toBe(404);
    expect((await get("/api/assets/ast_missing/content")).status).toBe(404);
    expect((await get("/api/assets/nope")).status).toBe(400);
    await svc.db
      .insertInto("assets")
      .values({ id: "ast_pending1", sha256: null, size_bytes: null, media_type: "image/png", filename: "a.png", title: null, width: null, height: null, duration_ms: null, status: "pending", created_by: "elly", created_at: new Date().toISOString() })
      .execute();
    expect((await get("/api/assets/ast_pending1")).status).toBe(200);
    expect((await get("/api/assets/ast_pending1/content")).status).toBe(409);
    const bad = await app.request("/api/assets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "x", filename: "a.png" }) });
    expect(bad.status).toBe(400);
  });

  it("places assets in the tree as file docs over HTTP", async () => {
    await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
    const asset = await svc.services.assets.createFromText({ text: "log", filename: "run.log" });
    const res = await app.request("/api/collections/arch/docs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Run log", asset: asset.uri }) });
    expect(res.status).toBe(201);
    expect((await res.json()) as any).toMatchObject({ kind: "file", asset: { uri: asset.uri, content_url: asset.content_url } });
  });
});

describe("requestedRange", () => {
  it("follows RFC 9110 for single ranges", () => {
    expect(requestedRange(undefined, undefined, '"e"', 10)).toBeNull();
    expect(requestedRange("bytes=0-0", undefined, '"e"', 10)).toEqual({ start: 0, end: 0 });
    expect(requestedRange("bytes=5-2", undefined, '"e"', 10)).toBeNull();
    expect(requestedRange("items=0-1", undefined, '"e"', 10)).toBeNull();
    expect(requestedRange("bytes=-", undefined, '"e"', 10)).toBeNull();
    expect(requestedRange("bytes=-0", undefined, '"e"', 10)).toBe("unsatisfiable");
    expect(requestedRange("bytes=-20", undefined, '"e"', 10)).toEqual({ start: 0, end: 9 });
    expect(requestedRange("bytes=0-", undefined, '"e"', 0)).toBe("unsatisfiable");
  });
});

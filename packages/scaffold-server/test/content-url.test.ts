// DOCS-8 (decisions.md D41): signed content URLs through the real auth middleware in token mode, the
// signing of content_url in /api responses, and the key stored in the data dir.
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScaffoldError } from "@scaffold/platform-core";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthenticate } from "../src/auth.js";
import { CONTENT_URL_KEY_FILE, loadContentUrlKey } from "../src/content-url-key.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { signContentUrls } from "../src/sign-content-urls.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-content-url-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const T0 = Date.parse("2026-12-03T10:03:00Z");
let now = T0;
let svc: ServerScaffold;
let drop: () => Promise<void>;
let app: Hono<Env>;
let auth: { Authorization: string };

beforeEach(async () => {
  now = T0;
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "server", kind: "human" } });
  const signer = new ContentUrlSigner(randomBytes(32), () => now);
  app = new Hono<Env>();
  app.onError((err, c) => c.json(err instanceof ScaffoldError ? err.toJSON() : { error: String(err) }, err instanceof ScaffoldError && err.code === "NOT_FOUND" ? 404 : 400));
  app.use("/api/*", createAuthenticate(svc, "token", signer));
  app.use("/api/*", signContentUrls(signer));
  registerApiRoutes(app);
  const { token } = await svc.services.tokens.createToken({ actor: "elly", kind: "human" });
  auth = { Authorization: `Bearer ${token}` };
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const json = async (path: string) => {
  const res = await app.request(path, { headers: auth });
  expect(res.status).toBe(200);
  return (await res.json()) as any;
};

async function textAsset(text = "hello\n", filename = "notes.txt") {
  const res = await app.request("/api/assets", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ text, filename }) });
  expect(res.status).toBe(201);
  return (await res.json()) as any;
}

describe("signed content URLs in token mode", () => {
  it("signs content_url in responses, and the signed URL reads the content without a token", async () => {
    const created = await textAsset();
    expect(created.content_url).toMatch(new RegExp(`^/api/assets/${created.id}/content\\?t=\\d+\\.[A-Za-z0-9_-]{43}$`));
    const read = await json(`/api/assets/${created.id}`);
    expect(read.content_url).toBe(created.content_url); // the same URL within the same ten minutes, so caches keep working

    const res = await app.request(read.content_url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("hello\n");
    const head = await app.request(read.content_url, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("6");
    // A range works too, which is what video seeking needs.
    expect((await app.request(read.content_url, { headers: { Range: "bytes=1-2" } })).status).toBe(206);
  });

  it("serves a JSON asset that mentions content_url byte for byte, plain and with a range", async () => {
    const text = '{\n  "content_url":   "/api/assets/ast_1/content",\n  "n": 1\n}\n';
    const created = await textAsset(text, "data.json");
    const res = await app.request(created.content_url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await res.text()).toBe(text); // not re-serialized or signed
    const range = await app.request(created.content_url, { headers: { Range: "bytes=4-20" } });
    expect(range.status).toBe(206);
    expect(await range.text()).toBe(text.slice(4, 21));
  });

  it("stays valid for an hour, then answers 401 saying the link expired", async () => {
    const { content_url } = await textAsset();
    now = T0 + 60 * 60 * 1000 - 1000;
    expect((await app.request(content_url)).status).toBe(200);
    now = T0 + 71 * 60 * 1000;
    const res = await app.request(content_url);
    expect(res.status).toBe(401);
    const body = (await res.json()) as any;
    expect(body.message).toContain("expired");
    expect(body.hint).toContain("Read the doc or asset again");
    // A fresh read gives a fresh link.
    const again = await json(`/api/assets/${content_url.split("/")[3]}`);
    expect((await app.request(again.content_url)).status).toBe(200);
    // The bearer token still works on its own.
    expect((await app.request(content_url, { headers: auth })).status).toBe(200);
  });

  it("refuses a tampered signature, another asset's signature, and a missing one", async () => {
    const a = await textAsset("a\n", "a.txt");
    const b = await textAsset("b\n", "b.txt");
    const t = new URL(a.content_url, "http://x").searchParams.get("t")!;
    const [exp, mac] = t.split(".") as [string, string];
    const flipped = `${mac.slice(0, 10)}${mac[10] === "A" ? "B" : "A"}${mac.slice(11)}`;
    for (const path of [
      `/api/assets/${a.id}/content?t=${exp}.${flipped}`, // tampered MAC
      `/api/assets/${a.id}/content?t=${Number(exp) + 600}.${mac}`, // later expiry, same MAC
      `/api/assets/${b.id}/content?t=${t}`, // a's signature on b
      `/api/assets/${a.id}/content?t=`, // empty
      `/api/assets/${a.id}/content?t=garbage`,
    ]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(401);
      expect(((await res.json()) as any).message, path).toMatch(/not valid for this file/);
    }
    const missing = await app.request(`/api/assets/${a.id}/content`);
    expect(missing.status).toBe(401);
    expect(((await missing.json()) as any).message).toBe("Missing access token.");
  });

  it("lets nothing but a GET or HEAD of that asset's content through", async () => {
    const a = await textAsset();
    const t = new URL(a.content_url, "http://x").search;
    expect((await app.request(`/api/assets/${a.id}${t}`)).status).toBe(401); // metadata
    expect((await app.request(`/api/assets/${a.id}/content/${t}`)).status).toBe(401);
    expect((await app.request(`/api/assets/${a.id}/content/x${t}`)).status).toBe(401);
    expect((await app.request(`/api/assets${t}&ids=${a.id}`)).status).toBe(401);
    expect((await app.request(`/api/docs/search${t}&q=x`)).status).toBe(401);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect((await app.request(a.content_url, { method, body: "x" })).status, method).toBe(401);
  });

  it("signs content URLs of file docs, batched asset reads and task attachments", async () => {
    const image = await textAsset("shot\n", "shot.txt");
    await app.request("/api/collections", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ key: "arch", name: "Architecture" }) });
    const created = await app.request("/api/collections/arch/docs", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Shot", asset: image.uri }),
    });
    expect(created.status).toBe(201);
    const doc = await json("/api/collections/arch/docs/shot");
    expect(doc.asset.content_url).toBe(image.content_url);

    const batch = await json(`/api/assets?ids=${image.id},ast_missing`);
    expect(batch.assets.map((x: any) => x.content_url)).toEqual([image.content_url]);

    const elly = await svc.as({ id: "elly", kind: "human" });
    await elly.services.spaces.createSpace({ name: "Web", key: "WEB" });
    await elly.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Fix it" }] });
    await elly.services.attachments.attach({ subject: "WEB-1", target: image.uri });
    const task = await json("/api/tasks/WEB-1");
    expect(task.attachments[0].content_url).toBe(image.content_url);
    expect((await app.request(task.attachments[0].content_url)).status).toBe(200);
  });
});

describe("the content URL key", () => {
  it("is generated once in the data dir and read back after a restart", () => {
    const dir = mkdtempSync(join(tmpdir(), "scaffold-key-"));
    try {
      const first = loadContentUrlKey(join(dir, "nested"));
      const again = loadContentUrlKey(join(dir, "nested"));
      expect(Buffer.from(again)).toEqual(Buffer.from(first));
      expect(first.length).toBe(32);
      const path = join(dir, "nested", CONTENT_URL_KEY_FILE);
      if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
      const signedBefore = new ContentUrlSigner(first, () => T0).signPath("/api/assets/ast_1/content");
      const t = signedBefore.split("t=")[1]!;
      expect(new ContentUrlSigner(again, () => T0).verify("ast_1", t)).toBe("valid");
      expect(new ContentUrlSigner(loadContentUrlKey(null), () => T0).verify("ast_1", t)).toBe("invalid");

      writeFileSync(path, "not a key\n");
      expect(() => loadContentUrlKey(join(dir, "nested"))).toThrow(/content URL key/);
      expect(readFileSync(path, "utf8")).toBe("not a key\n"); // left for the admin to delete
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("only signs asset content paths", () => {
    const signer = new ContentUrlSigner(randomBytes(32));
    expect(signer.signPath("/api/assets/ast_1/content")).toMatch(/\?t=/);
    for (const path of ["/api/assets/ast_1", "/api/assets/ast_1/content?x=1", "https://example.com/a.png", "/api/assets/AST_1/content"]) expect(signer.signPath(path)).toBe(path);
  });
});

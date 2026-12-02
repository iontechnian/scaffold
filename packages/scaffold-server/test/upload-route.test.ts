// DOCS-6: uploads end to end over a real HTTP server: request_upload over /mcp, the PUT with fetch
// (the upload URL's origin is the one the client reached /mcp at), and the content read back.
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve, type ServerType } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "@scaffold/platform-mcp";
import { ScaffoldError } from "@scaffold/platform-core";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env.js";
import { mcpModules, mcpServerInfo, openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-upload-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let server: ServerType;
let base: string;
let drop: () => Promise<void>;

// A 1x1 PNG.
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  const app = new Hono<Env>();
  app.use(async (c, next) => {
    c.set("svc", svc);
    await next();
  });
  app.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), err.code === "NOT_FOUND" ? 404 : err.code === "CONFLICT" ? 409 : 400);
    return c.json({ error: String(err) }, 500);
  });
  app.all("/mcp", async (c) => {
    const mcp = createMcpServer(c.get("svc"), mcpModules, mcpServerInfo);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await mcp.connect(transport);
    return transport.handleRequest(c.req.raw);
  });
  registerApiRoutes(app);
  await new Promise<void>((ready) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () => ready());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((done) => server.close(done));
  await svc.close();
  await drop();
});

describe("uploads over HTTP", () => {
  it("request_upload over /mcp, PUT with fetch, then read the content back", async () => {
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("request_upload");
    expect(tools).not.toContain("upload_file"); // stdio only
    const res = await client.callTool({ name: "request_upload", arguments: { files: [{ filename: "before.png" }, { filename: "after.png", media_type: "image/png" }] } });
    await client.close();
    expect(res.isError).toBeFalsy();
    const { uploads } = JSON.parse((res.content as { text: string }[])[0]!.text);
    expect(uploads).toHaveLength(2);
    expect(uploads[0].upload_url.startsWith(`${base}/api/uploads/upl_`)).toBe(true);
    expect(uploads[0].command).toContain(`"${uploads[0].upload_url}"`);

    const pending = await fetch(`${base}/api/assets/${uploads[0].uri.slice("asset://".length)}`);
    expect(((await pending.json()) as any).status).toBe("pending");

    const put = await fetch(uploads[0].upload_url, { method: "PUT", body: PNG, headers: { "Content-Type": "image/png" } });
    expect(put.status).toBe(200);
    const asset = (await put.json()) as any;
    expect(asset).toMatchObject({ uri: uploads[0].uri, status: "ready", size_bytes: PNG.length, width: 1, height: 1 });
    const content = await fetch(`${base}${asset.content_url}`);
    expect(content.status).toBe(200);
    expect(content.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await content.arrayBuffer())).toEqual(PNG);

    const again = await fetch(uploads[0].upload_url, { method: "PUT", body: PNG });
    expect(again.status).toBe(409);
    expect(((await again.json()) as any).hint).toContain("request_upload");

    // A streamed (chunked) body of the wrong type: refused with a hint naming the detected type.
    const wrong = await fetch(uploads[1].upload_url, { method: "PUT", body: new Blob(["just text"]).stream(), duplex: "half" } as RequestInit);
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as any).details).toMatchObject({ detected: "text" });
    const bad = await fetch(uploads[1].upload_url.replace(/t=.*/, "t=wrong"), { method: "PUT", body: PNG });
    expect(bad.status).toBe(404);
  });

  it("POST /api/uploads gives the web app the same URLs", async () => {
    const res = await fetch(`${base}/api/uploads`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files: [{ filename: "notes.md" }] }) });
    expect(res.status).toBe(201);
    const { uploads } = (await res.json()) as any;
    const put = await fetch(uploads[0].upload_url, { method: "PUT", body: "# Notes\n" });
    expect(((await put.json()) as any).media_type).toBe("text/markdown");
    expect(await (await fetch(`${base}/api/assets/${uploads[0].uri.slice(8)}/content`)).text()).toBe("# Notes\n");
  });
});

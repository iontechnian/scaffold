// GH-3 (docs/suite/github.md §3, decisions.md D63): the GitHub connection over HTTP. Admins connect
// (verified with GitHub, here a stubbed fetch), read and disconnect; members read only `connected`
// and `login`; agents are refused; the token never comes back; and there is no MCP tool for it.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { mcpModules, mcpServerInfo, openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase, testDialect } from "../../tasker-core/test/db.js";

const GOOD = "github_pat_11AAAAAAA0routesecret9fQ2";

let dataDir: string | null = null;
beforeAll(() => {
  if (testDialect === "postgres") dataDir = mkdtempSync(join(tmpdir(), "scaffold-github-route-"));
});
afterAll(() => {
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
const requests: { url: string; auth: string | null }[] = [];

beforeEach(async () => {
  if (dataDir) vi.stubEnv("SCAFFOLD_DATA_DIR", dataDir);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
  requests.length = 0;
  // GitHub's GET /user: the good token is accepted, anything else is a 401.
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization");
    requests.push({ url, auth });
    if (url !== "https://api.github.com/user") return new Response("{}", { status: 404 });
    if (auth !== `Bearer ${GOOD}`) return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ login: "octocat" }), { status: 200, headers: { "content-type": "application/json", "github-authentication-token-expiration": "2027-03-01 00:00:00 UTC" } });
  });
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
});

afterEach(async () => {
  await svc.close();
  await drop();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const app = () => {
  const a = new Hono<Env>();
  a.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  a.use("/api/*", createAuthenticate(svc, "token", new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(a);
  return a;
};

const call = async (a: Hono<Env>, method: string, token: string, body?: unknown) => {
  const res = await a.request("/api/github/connection", {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: JSON.parse(text) as any };
};

const issue = async (actor: string, role: "admin" | "member", kind: "human" | "agent" = "human") => (await svc.services.tokens.createToken({ actor, kind, role })).token;

describe("/api/github/connection", () => {
  it("lets a human admin connect, read and disconnect, never returning the token", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    expect((await call(a, "GET", admin)).body).toMatchObject({ connected: false, status: null });

    const put = await call(a, "PUT", admin, { token: GOOD });
    expect(put.status).toBe(200);
    expect(put.headers.get("cache-control")).toBe("no-store");
    expect(put.body).toMatchObject({ connected: true, status: "ok", login: "octocat", token_last4: "9fQ2", expires_at: "2027-03-01T00:00:00.000Z", connected_by: "alice" });
    expect(put.text).not.toContain(GOOD);
    expect(requests).toEqual([{ url: "https://api.github.com/user", auth: `Bearer ${GOOD}` }]);

    const got = await call(a, "GET", admin);
    expect(got.body).toEqual({ ...put.body, repos: [] });
    expect(got.text).not.toContain(GOOD);

    const del = await call(a, "DELETE", admin);
    expect(del.status).toBe(200);
    expect(del.body).toMatchObject({ connected: false });
    expect((await call(a, "DELETE", admin)).status).toBe(409);
  });

  it("answers a refused token with 400, GitHub's reason and a hint, and an empty body with 400", async () => {
    const a = app();
    const admin = await issue("alice", "admin");
    const bad = await call(a, "PUT", admin, { token: "ghp_notright1234" });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ error: "VALIDATION", message: expect.stringContaining("Bad credentials"), hint: expect.any(String) });
    expect(bad.text).not.toContain("ghp_notright1234");
    expect(bad.headers.get("cache-control")).toBe("no-store");
    expect((await call(a, "PUT", admin, {})).status).toBe(400);
    // Refused by the auth middleware before the route: still never cached.
    const unauthenticated = await call(a, "PUT", "scf_not_a_token", { token: GOOD });
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers.get("cache-control")).toBe("no-store");
    expect((await call(a, "PUT", admin, { token: " " })).status).toBe(400);
    expect((await call(a, "GET", admin)).body).toMatchObject({ connected: false });
  });

  it("refuses to connect without SCAFFOLD_SECRET_KEY, naming it", async () => {
    vi.stubEnv("SCAFFOLD_SECRET_KEY", undefined);
    const res = await call(app(), "PUT", await issue("alice", "admin"), { token: GOOD });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "VALIDATION", message: expect.stringContaining("SCAFFOLD_SECRET_KEY"), hint: expect.stringContaining("openssl rand -base64 32") });
    expect(requests).toEqual([]);
  });

  it("shows members only connected and login, and refuses their changes and agents' with 403", async () => {
    const a = app();
    await call(a, "PUT", await issue("alice", "admin"), { token: GOOD });
    const member = await issue("bob", "member");
    expect((await call(a, "GET", member)).body).toEqual({ connected: true, login: "octocat" });
    const forbidden = await call(a, "PUT", member, { token: GOOD });
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("cache-control")).toBe("no-store");
    expect((await call(a, "DELETE", member)).status).toBe(403);

    const agent = await issue("ci-bot", "admin", "agent");
    expect((await call(a, "GET", agent)).body).toMatchObject({ connected: true, status: "ok" });
    const refused = await call(a, "PUT", agent, { token: GOOD });
    expect(refused.status).toBe(403);
    expect(refused.body.message).toContain("ci-bot is an agent");
    expect((await call(a, "DELETE", agent)).status).toBe(403);
    expect((await call(a, "GET", member)).body.connected).toBe(true);
  });

  it("has no MCP tool", async () => {
    const server = await createMcpServer(svc, mcpModules, mcpServerInfo);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names.filter((n) => /github|connect/i.test(n))).toEqual([]);
    await client.close();
  });
});

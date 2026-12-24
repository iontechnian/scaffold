// TASKER-7 (decisions.md D50): token management over HTTP for the web app. Humans list and revoke
// their own tokens and their agents', and create an agent token for their own Claude Code that then
// works against /mcp; admins see, revoke and issue any; agent tokens are refused.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { ZodError } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ScaffoldError } from "@scaffold/platform-core";
import { createMcpServer } from "@scaffold/platform-mcp";
import { createAuthenticate } from "../src/auth.js";
import { ContentUrlSigner } from "../src/content-url-signer.js";
import type { Env } from "../src/env.js";
import { ERROR_STATUS } from "../src/error-status.js";
import { mcpModules, mcpServerInfo, openServer, type ServerScaffold } from "../src/modules.js";
import { registerApiRoutes } from "../src/routes/index.js";
import { validationError } from "../src/validation-error.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-tokens-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
});

afterEach(async () => {
  await svc.close();
  await drop();
});

/** The server's /api and /mcp, as index.ts mounts them. */
const appWith = () => {
  const app = new Hono<Env>();
  app.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  const authenticate = createAuthenticate(svc, new ContentUrlSigner(randomBytes(32)));
  app.use("/api/*", authenticate);
  app.use("/mcp", authenticate);
  app.all("/mcp", async (c) => {
    const server = await createMcpServer(c.get("svc"), mcpModules, mcpServerInfo);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  });
  registerApiRoutes(app);
  return app;
};

const call = async (app: Hono<Env>, method: string, path: string, token?: string, body?: unknown) => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
};

/** An MCP client on the app's /mcp with a bearer token, as a `.mcp.json` HTTP server entry would connect. */
const mcpClient = async (app: Hono<Env>, token: string) => {
  const client = new Client({ name: "tokens-route-test", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://scaffold.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => app.request(String(url), init as RequestInit),
  });
  await client.connect(transport);
  return client;
};

const issue = async (actor: string, opts: { role?: "admin" | "member"; kind?: "human" | "agent"; owner?: string } = {}) =>
  (await svc.services.tokens.createToken({ actor, kind: opts.kind, role: opts.role, owner: opts.owner, label: `${actor}-cli` })).token;

describe("access tokens over HTTP", () => {
  it("lets a human create an agent token for their own Claude Code, which then works against /mcp", async () => {
    const app = appWith();
    const bob = await issue("bob");

    const created = await call(app, "POST", "/api/tokens", bob, { agent: "bob-claude", display_name: "Bob's Claude Code", label: "laptop" });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    expect(created.body).toMatchObject({ actor: "bob-claude", actor_kind: "agent", role: "member", owner: "bob", label: "laptop", revoked_at: null });
    expect(created.body.token).toMatch(/^scf_/);

    const mcp = await mcpClient(app, created.body.token);
    const result = await mcp.callTool({ name: "get_overview", arguments: {} });
    const overview = JSON.parse((result.content as { text: string }[])[0]!.text);
    expect(overview.you).toMatchObject({ id: "bob-claude", kind: "agent", role: "member", works_for: "bob" });
    await mcp.close();

    // Listed for Bob with its last use, without the secret or its hash; the activity log has it.
    const listed = await call(app, "GET", "/api/tokens", bob);
    expect(listed.body.map((t: any) => t.actor)).toEqual(["bob-claude", "bob"]);
    expect(listed.body[0].last_used_at).not.toBeNull();
    for (const t of listed.body) {
      expect(t).not.toHaveProperty("token");
      expect(t).not.toHaveProperty("token_hash");
    }
    const activity = await call(app, "GET", "/api/activity?limit=50", bob);
    expect(activity.body.entries.some((e: any) => e.action === "token_created" && e.summary.includes("an agent working for bob"))).toBe(true);
  });

  it("doesn't let a member see or revoke other people's tokens", async () => {
    const app = appWith();
    const bob = await issue("bob");
    const dave = await issue("dave");
    const davesAgent = (await call(app, "POST", "/api/tokens", dave, { agent: "dave-claude" })).body;
    const bobsAgent = (await call(app, "POST", "/api/tokens", bob, { agent: "bob-claude" })).body;

    const mine = await call(app, "GET", "/api/tokens?revoked=true", bob);
    expect(mine.body.map((t: any) => t.actor).sort()).toEqual(["bob", "bob-claude"]);
    const all = await call(app, "GET", "/api/tokens?all=true", bob);
    expect(all.status).toBe(403);
    expect(all.body.hint).toContain("admin");
    // The query is checked against listAccessTokensShape: a flag is true or false, nothing else.
    expect((await call(app, "GET", "/api/tokens?revoked=yes", bob)).status).toBe(400);
    expect((await call(app, "GET", "/api/tokens?all=false", bob)).body.map((t: any) => t.actor).sort()).toEqual(["bob", "bob-claude"]);

    // Another person's token is unknown to Bob, and stays active.
    const daveTokenId = (await call(app, "GET", "/api/tokens", dave)).body.find((t: any) => t.actor === "dave").id;
    for (const id of [daveTokenId, davesAgent.id]) expect((await call(app, "DELETE", `/api/tokens/${id}`, bob)).status).toBe(404);
    expect((await call(app, "GET", "/api/overview", davesAgent.token)).status).toBe(200);
    // Bob can't create a token under Dave's agent's id either.
    expect((await call(app, "POST", "/api/tokens", bob, { agent: "dave-claude" })).status).toBe(403);

    // His own agent's token he revokes; it stops working, the revoke is logged and can't be repeated.
    const revoked = await call(app, "DELETE", `/api/tokens/${bobsAgent.id}`, bob);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked_at).not.toBeNull();
    expect((await call(app, "GET", "/api/overview", bobsAgent.token)).status).toBe(401);
    expect((await call(app, "DELETE", `/api/tokens/${bobsAgent.id}`, bob)).status).toBe(409);
    expect((await call(app, "GET", "/api/tokens", bob)).body.map((t: any) => t.actor)).toEqual(["bob"]);
    const activity = await call(app, "GET", "/api/activity?limit=50", bob);
    const entries = activity.body.entries.filter((e: any) => e.action === "token_revoked");
    expect(entries.map((e: any) => e.summary)).toEqual([`bob revoked bob-claude's access token ${bobsAgent.id}`]);
  });

  it("refuses agent tokens with 403 on every token route", async () => {
    const app = appWith();
    const bob = await issue("bob");
    const agentTokens = [(await call(app, "POST", "/api/tokens", bob, { agent: "bob-claude" })).body.token, await issue("ci-bot", { kind: "agent", role: "admin" })];
    const bobsId = (await call(app, "GET", "/api/tokens", bob)).body.find((t: any) => t.actor === "bob").id;
    for (const token of agentTokens) {
      const list = await call(app, "GET", "/api/tokens", token);
      expect(list.status).toBe(403);
      expect(list.body).toMatchObject({ error: "FORBIDDEN" });
      expect(list.body.hint).toContain("web app");
      expect((await call(app, "POST", "/api/tokens", token, { agent: "more-claude" })).status).toBe(403);
      expect((await call(app, "POST", "/api/tokens/cli", token, {})).status).toBe(403);
      expect((await call(app, "POST", "/api/tokens/issue", token, { actor: "eve" })).status).toBe(403);
      expect((await call(app, "DELETE", `/api/tokens/${bobsId}`, token)).status).toBe(403);
    }
    expect((await svc.services.tokens.listTokens()).map((t) => t.actor).sort()).toEqual(["bob", "bob-claude", "ci-bot"]);
  });

  it("lets an admin list, revoke and issue any token, and a member issue none", async () => {
    const app = appWith();
    const carol = await issue("carol", { role: "admin" });
    const bob = await issue("bob");

    const issued = await call(app, "POST", "/api/tokens/issue", carol, { actor: "eve-claude", kind: "agent", for: "bob", label: "eve's box" });
    expect(issued.status).toBe(201);
    expect(issued.body).toMatchObject({ actor: "eve-claude", actor_kind: "agent", owner: "bob", role: "member" });
    expect(issued.body.token).toMatch(/^scf_/);
    const human = await call(app, "POST", "/api/tokens/issue", carol, { actor: "frank", role: "admin" });
    expect(human.body).toMatchObject({ actor: "frank", actor_kind: "human", role: "admin", owner: null });
    // An agent token working for Bob shows in Bob's list too.
    expect((await call(app, "GET", "/api/tokens", bob)).body.map((t: any) => t.actor)).toEqual(["eve-claude", "bob"]);

    const all = await call(app, "GET", "/api/tokens?all=true", carol);
    expect(all.body.map((t: any) => t.actor).sort()).toEqual(["bob", "carol", "eve-claude", "frank"]);
    const bobsId = all.body.find((t: any) => t.actor === "bob").id;
    expect((await call(app, "DELETE", `/api/tokens/${bobsId}`, carol)).status).toBe(200);
    expect((await call(app, "GET", "/api/overview", bob)).status).toBe(401);

    const member = await issue("dave");
    const refused = await call(app, "POST", "/api/tokens/issue", member, { actor: "mallory" });
    expect(refused.status).toBe(403);
    expect(refused.body.hint).toContain("admin");
    expect((await call(app, "POST", "/api/tokens/issue", carol, { actor: "x", kind: "robot" })).status).toBe(400);
  });

  it("lets a person create a CLI token for themselves, with their role or a lower one, which the token routes accept (PLAT-26)", async () => {
    const app = appWith();
    const bob = await issue("bob");
    const created = await call(app, "POST", "/api/tokens/cli", bob, { label: "laptop" });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    expect(created.body).toMatchObject({ actor: "bob", actor_kind: "human", role: "member", owner: null, label: "laptop" });
    // Unlike an agent token, it may manage Bob's tokens, as `scaffold token` does after `scaffold login`.
    const listed = await call(app, "GET", "/api/tokens", created.body.token);
    expect(listed.status).toBe(200);
    expect(listed.body.map((t: any) => t.label)).toEqual(["laptop", "bob-cli"]);
    expect((await call(app, "GET", "/api/session", created.body.token)).body).toMatchObject({ actor: { id: "bob", kind: "human" }, role: "member" });

    const raised = await call(app, "POST", "/api/tokens/cli", bob, { role: "admin" });
    expect(raised.status).toBe(403);
    expect(raised.body.hint).toContain("admin");
    expect((await call(app, "POST", "/api/tokens/cli", bob, { role: "owner" })).status).toBe(400);

    const carol = await issue("carol", { role: "admin" });
    expect((await call(app, "POST", "/api/tokens/cli", carol, { role: "admin" })).body).toMatchObject({ actor: "carol", role: "admin" });
    expect((await call(app, "POST", "/api/tokens/cli", carol, { role: "member" })).body).toMatchObject({ actor: "carol", role: "member" });
  });

  it("refuses a request without a credential instead of acting as the server's base handle", async () => {
    const app = appWith();
    const refused = await call(app, "POST", "/api/tokens", undefined, { agent: "elly-claude" });
    expect(refused.status).toBe(401);
    expect(refused.body.hint).toContain("scaffold token create");
    expect((await call(app, "GET", "/api/tokens")).status).toBe(401);
    expect(await svc.services.tokens.countTokens()).toBe(0);
  });
});

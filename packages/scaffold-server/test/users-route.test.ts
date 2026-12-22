// PLAT-16 (docs/suite/instance.md §2, decisions.md D87 (4)): admins create, list, disable, enable and
// reset users over HTTP; disabling ends the user's sessions and revokes their tokens and their
// agents' tokens, logging each; people change their own password. No secret is ever logged.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import { call, cookieValue, signIn, tokenModeApp } from "./session-test-app.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-users-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
let app: ReturnType<typeof tokenModeApp>;
let admin: string;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  app = tokenModeApp(svc);
  await svc.services.users.createUser({ id: "root", password: "root-password", role: "admin", display_name: "Root" });
  admin = await signIn(app, "root", "root-password");
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const activity = async () => (await svc.db.selectFrom("activity").select(["actor_id", "action", "summary", "changes"]).orderBy("id").execute()) as { actor_id: string; action: string; summary: string; changes: string | null }[];

describe("admins manage users", () => {
  it("creates and lists users, never showing a password or its hash", async () => {
    const created = await call(app, "/api/users", { method: "POST", cookie: admin, body: { id: "Alice", password: "alice-password", display_name: "Alice" } });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    expect(created.body).toMatchObject({ id: "alice", display_name: "Alice", role: "member", disabled: false, disabled_at: null });
    const list = await call(app, "/api/users", { cookie: admin });
    expect(list.body.map((u: any) => [u.id, u.role])).toEqual([
      ["alice", "member"],
      ["root", "admin"],
    ]);
    expect(JSON.stringify(list.body)).not.toMatch(/hash|salt|password"/);
    expect(await signIn(app, "alice", "alice-password")).toMatch(/^scs_/);

    const entry = (await activity()).find((e) => e.action === "user_created" && e.actor_id === "root")!;
    expect(entry.summary).toBe("Root created a member user Alice");
    expect(JSON.stringify(await activity())).not.toContain("alice-password");
  });

  it("gives an existing human a password, but refuses agents, existing users and short passwords", async () => {
    await svc.services.tokens.createToken({ actor: "bob" });
    await svc.services.tokens.createToken({ actor: "ci-bot", kind: "agent" });
    expect((await call(app, "/api/users", { method: "POST", cookie: admin, body: { id: "bob", password: "bob-password" } })).status).toBe(201);
    const agent = await call(app, "/api/users", { method: "POST", cookie: admin, body: { id: "ci-bot", password: "bot-password" } });
    expect(agent.status).toBe(409);
    expect((await call(app, "/api/users", { method: "POST", cookie: admin, body: { id: "bob", password: "other-password" } })).status).toBe(409);
    const short = await call(app, "/api/users", { method: "POST", cookie: admin, body: { id: "carol", password: "short" } });
    expect(short.status).toBe(400);
    expect(short.body.hint).toMatch(/at least 8/);
  });

  it("is admin-only, and refused to agents even with an admin token", async () => {
    await svc.services.users.createUser({ id: "alice", password: "alice-password" });
    const member = await signIn(app, "alice", "alice-password");
    for (const [path, method, body] of [
      ["/api/users", "GET", undefined],
      ["/api/users", "POST", { id: "carol", password: "carol-password" }],
      ["/api/users/root/disable", "POST", undefined],
      ["/api/users/root/password", "PUT", { password: "new-password" }],
      ["/api/users/root/sessions", "DELETE", undefined],
    ] as const) {
      expect((await call(app, path, { method, body, cookie: member })).status, `${method} ${path}`).toBe(403);
    }
    const agentAdmin = await svc.services.tokens.createToken({ actor: "admin-bot", kind: "agent", role: "admin" });
    expect((await call(app, "/api/users", { method: "POST", token: agentAdmin.token, body: { id: "carol", password: "carol-password" } })).status).toBe(403);
  });

  it("resets a password, which signs the user out everywhere", async () => {
    await svc.services.users.createUser({ id: "alice", password: "alice-password" });
    const session = await signIn(app, "alice", "alice-password");
    const res = await call(app, "/api/users/alice/password", { method: "PUT", cookie: admin, body: { password: "fresh-password" } });
    expect(res.status).toBe(200);
    expect((await call(app, "/api/session", { cookie: session })).status).toBe(401);
    expect((await call(app, "/api/session", { method: "POST", body: { username: "alice", password: "alice-password" } })).status).toBe(401);
    expect(await signIn(app, "alice", "fresh-password")).toMatch(/^scs_/);
    expect((await activity()).find((e) => e.action === "password_reset")!.summary).toBe("Root reset the password of alice, ending 1 session");
    expect(JSON.stringify(await activity())).not.toContain("fresh-password");
  });

  it("ends a user's sessions", async () => {
    await svc.services.users.createUser({ id: "alice", password: "alice-password" });
    const a = await signIn(app, "alice", "alice-password");
    const b = await signIn(app, "alice", "alice-password");
    const res = await call(app, "/api/users/alice/sessions", { method: "DELETE", cookie: admin });
    expect(res.body).toEqual({ ended: 2 });
    for (const s of [a, b]) expect((await call(app, "/api/session", { cookie: s })).status).toBe(401);
    expect((await call(app, "/api/session", { cookie: admin })).status).toBe(200);
  });
});

describe("disabling a user", () => {
  it("ends their sessions and revokes their tokens and their agents' tokens, logging each; enabling restores sign-in only", async () => {
    await svc.services.users.createUser({ id: "alice", password: "alice-password" });
    const session = await signIn(app, "alice", "alice-password");
    const own = await svc.services.tokens.createToken({ actor: "alice", label: "laptop" });
    const aliceSvc = await svc.authenticate(own.token);
    const agent = await aliceSvc!.services.tokens.createAgentToken({ agent: "alice-claude" });
    const bystander = await svc.services.tokens.createToken({ actor: "bob" });

    const res = await call(app, "/api/users/alice/disable", { method: "POST", cookie: admin });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "alice", disabled: true });
    expect(res.body.disabled_at).not.toBeNull();

    expect((await call(app, "/api/session", { cookie: session })).status).toBe(401);
    expect((await call(app, "/api/session", { token: own.token })).status).toBe(401);
    expect((await call(app, "/api/session", { token: agent.token })).status).toBe(401);
    expect((await call(app, "/api/session", { token: bystander.token })).status).toBe(200);
    expect((await call(app, "/api/session", { method: "POST", body: { username: "alice", password: "alice-password" } })).status).toBe(403);

    const entries = (await activity()).filter((e) => e.actor_id === "root" && ["user_disabled", "token_revoked"].includes(e.action));
    expect(entries[0]!.summary).toBe("Root disabled user alice, ending 1 session and revoking 2 access tokens");
    expect(entries.slice(1).map((e) => e.summary).sort()).toEqual(
      [`Root revoked alice's access token ${own.id} (laptop) on disabling alice`, `Root revoked alice-claude's (an agent working for alice) access token ${agent.id} on disabling alice`].sort(),
    );
    for (const e of await activity()) {
      expect(e.summary).not.toContain(own.token);
      expect(e.summary).not.toContain(session);
    }

    const again = await call(app, "/api/users/alice/disable", { method: "POST", cookie: admin });
    expect(again.status).toBe(409);
    const enabled = await call(app, "/api/users/alice/enable", { method: "POST", cookie: admin });
    expect(enabled.body).toMatchObject({ disabled: false, disabled_at: null });
    expect(await signIn(app, "alice", "alice-password")).toMatch(/^scs_/);
    expect((await call(app, "/api/session", { token: own.token })).status).toBe(401);
  });

  it("refuses to disable yourself", async () => {
    const res = await call(app, "/api/users/root/disable", { method: "POST", cookie: admin });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/yourself/);
  });
});

describe("changing your own password", () => {
  beforeEach(async () => {
    await svc.services.users.createUser({ id: "alice", password: "alice-password" });
  });

  it("needs the current password, and signs out your other sessions but not this one", async () => {
    const here = await signIn(app, "alice", "alice-password");
    const elsewhere = await signIn(app, "alice", "alice-password");
    const wrong = await call(app, "/api/users/me/password", { method: "PUT", cookie: here, body: { current_password: "not-it-at-all", new_password: "newer-password" } });
    expect(wrong.status).toBe(403);
    const res = await call(app, "/api/users/me/password", { method: "PUT", cookie: here, body: { current_password: "alice-password", new_password: "newer-password" } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "alice" });
    expect((await call(app, "/api/session", { cookie: here })).status).toBe(200);
    expect((await call(app, "/api/session", { cookie: elsewhere })).status).toBe(401);
    expect(await signIn(app, "alice", "newer-password")).toMatch(/^scs_/);
    expect((await activity()).find((e) => e.action === "password_changed")!.summary).toBe("alice changed their password, ending 1 other session");
    expect(JSON.stringify(await activity())).not.toMatch(/newer-password|alice-password/);
  });

  it("works for a member, and ending your own sessions clears your cookie", async () => {
    const here = await signIn(app, "alice", "alice-password");
    const res = await call(app, "/api/users/me/sessions", { method: "DELETE", cookie: here });
    expect(res.body).toEqual({ ended: 1 });
    expect(cookieValue(res.setCookie)).toBe("");
  });
});

// PLAT-22 (docs/suite/instance.md §4, decisions.md D97): `scaffold login` through the browser. The
// CLI starts a request and polls it without a credential; a person signed in to the web app approves
// or denies it by its user code; the approved poll gets a CLI token for that person, once.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import { call, signIn, tokenModeApp } from "./session-test-app.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-cli-login-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
let app: ReturnType<typeof tokenModeApp>;
let alice: string;
let root: string;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  app = tokenModeApp(svc);
  await svc.services.users.createUser({ id: "alice", password: "alice-password", display_name: "Alice" });
  await svc.services.users.createUser({ id: "root", password: "root-password", role: "admin" });
  alice = await signIn(app, "alice", "alice-password");
  root = await signIn(app, "root", "root-password");
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const activity = async () => (await svc.db.selectFrom("activity").select(["actor_id", "action", "summary"]).orderBy("id").execute()) as { actor_id: string; action: string; summary: string }[];

/** The CLI's calls: no cookie, no token, no X-Scaffold-Request. */
const start = (body: unknown = { label: "laptop" }, peer = "203.0.113.9") => call(app, "/api/cli-login/start", { method: "POST", body, csrf: false, peer });
const poll = (device_code: string) => call(app, "/api/cli-login/poll", { method: "POST", body: { device_code }, csrf: false });

describe("the CLI's browser sign-in", () => {
  it("starts without a credential, waits, and after the person approves gives the CLI their token once", async () => {
    const started = await start();
    expect(started.status).toBe(201);
    expect(started.headers.get("cache-control")).toBe("no-store");
    const { device_code, user_code, interval } = started.body;
    expect(device_code).toMatch(/^scd_/);
    expect(user_code).toMatch(/^[B-Z]{4}-[B-Z]{4}$/);
    expect(interval).toBe(2);
    expect((await poll(device_code)).body).toMatchObject({ status: "pending" });

    const seen = await call(app, `/api/cli-login/requests/${user_code.toLowerCase().replace("-", "")}`, { cookie: alice });
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ user_code, label: "laptop", client_address: "203.0.113.9", status: "pending", decided_by: null });

    const approved = await call(app, `/api/cli-login/requests/${user_code}/approve`, { method: "POST", cookie: alice, body: { label: "work laptop" } });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: "approved", decided_by: "alice", label: "work laptop" });
    expect(JSON.stringify(approved.body)).not.toContain("scf_");

    const got = await poll(device_code);
    expect(got.status).toBe(200);
    expect(got.headers.get("cache-control")).toBe("no-store");
    expect(got.body).toMatchObject({ status: "approved", role: "member", token: { actor: "alice", actor_kind: "human", role: "member", label: "work laptop" } });
    const me = await call(app, "/api/session", { token: got.body.token.token });
    expect(me.body).toMatchObject({ actor: { id: "alice" }, role: "member", method: "token" });

    const again = await poll(device_code);
    expect(again.status).toBe(404);
    expect(again.body.hint).toContain("scaffold login");

    const entries = await activity();
    expect(entries.find((e) => e.action === "cli_login_approved")).toMatchObject({ actor_id: "alice", summary: `Alice approved a CLI sign-in from 203.0.113.9 (${user_code}), for a member token labelled "work laptop"` });
    expect(entries.find((e) => e.action === "token_created")).toMatchObject({ actor_id: "alice" });
    expect(JSON.stringify(entries)).not.toContain(got.body.token.token);
  });

  it("gives the CLI nothing when the person denies it", async () => {
    const { device_code, user_code } = (await start()).body;
    const denied = await call(app, `/api/cli-login/requests/${user_code}/deny`, { method: "POST", cookie: alice });
    expect(denied.body).toMatchObject({ status: "denied", decided_by: "alice" });
    expect((await poll(device_code)).body).toEqual({ status: "denied" });
    expect((await poll(device_code)).status).toBe(404);
    expect((await activity()).find((e) => e.action === "cli_login_denied")!.summary).toBe(`Alice denied a CLI sign-in from 203.0.113.9 (${user_code})`);
    expect((await activity()).some((e) => e.action === "token_created")).toBe(false);
  });

  it("lets a person approve their own role or a lower one", async () => {
    const a = (await start()).body;
    const refused = await call(app, `/api/cli-login/requests/${a.user_code}/approve`, { method: "POST", cookie: alice, body: { role: "admin" } });
    expect(refused.status).toBe(403);
    expect((await poll(a.device_code)).body.status).toBe("pending");

    const b = (await start()).body;
    await call(app, `/api/cli-login/requests/${b.user_code}/approve`, { method: "POST", cookie: root, body: { role: "admin" } });
    expect((await poll(b.device_code)).body).toMatchObject({ status: "approved", role: "admin", token: { actor: "root", role: "admin" } });
  });

  it("refuses agents, persona connections and cookie writes without the CSRF header", async () => {
    const { device_code, user_code } = (await start()).body;
    const agent = (await svc.services.tokens.createToken({ actor: "alice-claude", kind: "agent", owner: "alice", role: "admin" })).token;
    expect((await call(app, `/api/cli-login/requests/${user_code}`, { token: agent })).status).toBe(403);
    expect((await call(app, `/api/cli-login/requests/${user_code}/approve`, { method: "POST", token: agent })).status).toBe(403);
    expect((await call(app, `/api/cli-login/requests/${user_code}/approve`, { method: "POST", cookie: alice, csrf: false })).status).toBe(403);
    expect((await call(app, `/api/cli-login/requests/${user_code}`)).status).toBe(401);
    expect((await poll(device_code)).body.status).toBe("pending");
  });

  it("decides a request once, and refuses codes that are malformed, unknown or expired", async () => {
    const { device_code, user_code } = (await start()).body;
    await call(app, `/api/cli-login/requests/${user_code}/approve`, { method: "POST", cookie: alice });
    const twice = await call(app, `/api/cli-login/requests/${user_code}/deny`, { method: "POST", cookie: root });
    expect(twice.status).toBe(409);
    expect(twice.body.message).toContain("already approved by alice");

    expect((await call(app, "/api/cli-login/requests/AAAA-1111", { cookie: alice })).status).toBe(400);
    expect((await call(app, "/api/cli-login/requests/BBBB-CCCC", { cookie: alice })).status).toBe(404);
    expect((await poll("scd_nope")).status).toBe(404);

    const late = (await start()).body;
    await svc.db.updateTable("cli_logins").set({ expires_at: new Date(Date.now() - 1000) }).where("user_code", "=", late.user_code).execute();
    expect((await call(app, `/api/cli-login/requests/${late.user_code}/approve`, { method: "POST", cookie: alice })).status).toBe(404);
    const expired = await poll(late.device_code);
    expect(expired.status).toBe(404);
    expect(expired.body.message).toContain("expired");
    expect((await poll(device_code)).body.status).toBe("approved");
  });

  it("issues nothing when the approver was disabled before the CLI collected it", async () => {
    const { device_code, user_code } = (await start()).body;
    await call(app, `/api/cli-login/requests/${user_code}/approve`, { method: "POST", cookie: alice });
    await call(app, "/api/users/alice/disable", { method: "POST", cookie: root });
    const res = await poll(device_code);
    expect(res.status).toBe(403);
    expect((await activity()).some((e) => e.action === "token_created")).toBe(false);
  });

  it("limits how many requests wait at once from one address, with Retry-After", async () => {
    for (let i = 0; i < 5; i++) expect((await start()).status).toBe(201);
    const full = await start();
    expect(full.status).toBe(429);
    expect(full.headers.get("retry-after")).toBe("60");
    expect(full.body.hint).toContain("--token");
    expect((await start(undefined, "198.51.100.7")).status).toBe(201);
  });

  it("counts clients whose address it can't tell as one, so they can't use up the pool for everyone", async () => {
    // A private peer that isn't a trusted proxy (e.g. Docker's port forwarding) has no client address.
    for (let i = 0; i < 10; i++) expect((await start(undefined, "172.17.0.1")).status).toBe(201);
    const full = await start(undefined, "172.17.0.1");
    expect(full.status).toBe(429);
    expect(full.body.hint).toContain("SCAFFOLD_TRUSTED_PROXIES");
    expect((await start(undefined, "10.0.0.8")).status).toBe(429);
    expect((await start(undefined, "203.0.113.9")).status).toBe(201);
  });

  it("holds the caps when starts arrive at once", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => start()));
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(7);
  });
});

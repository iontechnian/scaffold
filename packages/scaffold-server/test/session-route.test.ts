// PLAT-16 (docs/suite/instance.md §2, decisions.md D87): people sign in with a password and get an
// httpOnly, SameSite=Lax session cookie that lasts 30 days from its last use; the auth middleware
// checks a bearer token first (an invalid one is a 401 even with a cookie), then the cookie, whose
// changes need X-Scaffold-Request: 1 and a matching Origin.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashSessionId } from "@scaffold/platform-core";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import { call, cookieValue, signIn, tokenModeApp } from "./session-test-app.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-session-route-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

let svc: ServerScaffold;
let drop: () => Promise<void>;
let app: ReturnType<typeof tokenModeApp>;

beforeEach(async () => {
  const db = await freshDatabase();
  drop = db.drop;
  svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  app = tokenModeApp(svc);
  await svc.services.users.createUser({ id: "alice", password: "alice-password", display_name: "Alice" });
  await svc.services.users.createUser({ id: "root", password: "root-password", role: "admin" });
});

afterEach(async () => {
  await svc.close();
  await drop();
});

const sessionRow = (id: string) => svc.db.selectFrom("sessions").selectAll().where("id_hash", "=", hashSessionId(id)).executeTakeFirst();
const DAY = 24 * 60 * 60 * 1000;

describe("signing in", () => {
  it("sets an httpOnly, SameSite=Lax cookie and the session acts as the user", async () => {
    const res = await call(app, "/api/session", { method: "POST", body: { username: "Alice", password: "alice-password" }, headers: { "User-Agent": "Mozilla/5.0 (test)" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.body).toMatchObject({ actor: { id: "alice", kind: "human", display_name: "Alice" }, role: "member", method: "session" });
    expect(res.setCookie).toMatch(/HttpOnly/);
    expect(res.setCookie).toMatch(/SameSite=Lax/);
    expect(res.setCookie).toMatch(/Path=\//);
    expect(res.setCookie).toMatch(/Max-Age=259(1999|2000);/);
    expect(res.setCookie).not.toMatch(/Secure/);
    const id = cookieValue(res.setCookie)!;
    expect(id).toMatch(/^scs_/);

    // Only the hash is stored, with the user agent.
    const row = await sessionRow(id);
    expect(row).toMatchObject({ actor_id: "alice", user_agent: "Mozilla/5.0 (test)" });
    expect(JSON.stringify(await svc.db.selectFrom("sessions").selectAll().execute())).not.toContain(id);

    const me = await call(app, "/api/session", { cookie: id });
    expect(me.body).toMatchObject({ actor: { id: "alice" }, role: "member", method: "session", via: null });
    expect(Date.parse(me.body.expires_at) - Date.now()).toBeGreaterThan(29 * DAY);

    // The sign-in is logged as the user, without the password.
    const entries = await svc.db.selectFrom("activity").select(["actor_id", "action", "summary"]).where("action", "=", "signed_in").execute();
    expect(entries).toEqual([{ actor_id: "alice", action: "signed_in", summary: "Alice signed in (Mozilla/5.0)" }]);
    expect(JSON.stringify(await svc.db.selectFrom("activity").selectAll().execute())).not.toContain("password");
  });

  it("marks the cookie Secure over HTTPS, directly or behind a proxy", async () => {
    const direct = await call(app, "/api/session", { method: "POST", body: { username: "alice", password: "alice-password" }, url: "https://scaffold.test" });
    expect(direct.setCookie).toMatch(/Secure/);
    const proxied = await call(app, "/api/session", { method: "POST", body: { username: "alice", password: "alice-password" }, headers: { "X-Forwarded-Proto": "https", Origin: "https://scaffold.test" } });
    expect(proxied.status).toBe(200);
    expect(proxied.setCookie).toMatch(/Secure/);
  });

  it("refuses a wrong password and an unknown user alike, without a cookie", async () => {
    for (const body of [
      { username: "alice", password: "wrong-password" },
      { username: "nobody", password: "alice-password" },
      { username: "Not A Valid Id!", password: "alice-password" },
    ]) {
      const res = await call(app, "/api/session", { method: "POST", body });
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ error: "UNAUTHORIZED", message: "Wrong username or password." });
      expect(res.setCookie).toBeNull();
    }
    expect(await svc.db.selectFrom("sessions").selectAll().execute()).toEqual([]);
  });

  it("refuses a disabled user's right password with 403", async () => {
    await svc.services.users.disableUser("alice");
    const res = await call(app, "/api/session", { method: "POST", body: { username: "alice", password: "alice-password" } });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/disabled/);
    expect(res.setCookie).toBeNull();
  });

  it("needs the CSRF header and a matching Origin, so a cross-site form can't sign a browser in", async () => {
    const body = { username: "alice", password: "alice-password" };
    expect((await call(app, "/api/session", { method: "POST", body, csrf: false })).status).toBe(403);
    expect((await call(app, "/api/session", { method: "POST", body, headers: { Origin: "https://evil.example" } })).status).toBe(403);
    expect((await call(app, "/api/session", { method: "POST", body, headers: { Origin: "http://scaffold.test" } })).status).toBe(200);
  });
});

describe("a user's id", () => {
  it("can't be taken as an agent persona before the user first signs in", async () => {
    await svc.services.users.createUser({ id: "bob", password: "bob-password" });
    const mallory = await svc.authenticate((await svc.services.tokens.createToken({ actor: "mallory" })).token);
    await expect(mallory!.services.actors.registerAgent({ id: "bob", display_name: "Bob" })).rejects.toMatchObject({ code: "CONFLICT" });
    // Not by an admin issuing an agent token for it either.
    await expect(svc.services.tokens.createToken({ actor: "bob", kind: "agent" })).rejects.toMatchObject({ code: "CONFLICT" });
    const session = await signIn(app, "bob", "bob-password");
    expect((await call(app, "/api/session", { cookie: session })).body).toMatchObject({ actor: { id: "bob", kind: "human" } });
  });

  it("doesn't sign in, or keep a session, once its actor is no longer a human", async () => {
    const session = await signIn(app, "alice", "alice-password");
    await svc.db.updateTable("actors").set({ kind: "agent" }).where("id", "=", "alice").execute();
    expect((await call(app, "/api/session", { cookie: session })).status).toBe(401);
    expect((await call(app, "/api/session", { method: "POST", body: { username: "alice", password: "alice-password" } })).status).toBe(401);
  });
});

describe("the session's role", () => {
  it("comes from the user's credential, not from their tokens", async () => {
    const memberToken = await svc.services.tokens.createToken({ actor: "root", role: "member" });
    const adminSession = await signIn(app, "root", "root-password");
    expect((await call(app, "/api/users", { cookie: adminSession })).status).toBe(200);
    // The token keeps its own role.
    expect((await call(app, "/api/users", { token: memberToken.token })).status).toBe(403);
    const memberSession = await signIn(app, "alice", "alice-password");
    expect((await call(app, "/api/users", { cookie: memberSession })).status).toBe(403);
  });
});

describe("the middleware", () => {
  it("checks a bearer token before the cookie: an invalid one is a 401, never the cookie's user", async () => {
    const session = await signIn(app, "alice", "alice-password");
    const bad = await call(app, "/api/session", { cookie: session, token: "scf_not-a-real-token" });
    expect(bad.status).toBe(401);
    expect(bad.body.message).toBe("Invalid or revoked access token.");
    const basic = await call(app, "/api/session", { cookie: session, headers: { Authorization: "Basic YWxpY2U6eA==" } });
    expect(basic.status).toBe(401);

    // A valid token wins over the cookie.
    const tok = await svc.services.tokens.createToken({ actor: "bob" });
    const both = await call(app, "/api/session", { cookie: session, token: tok.token });
    expect(both.body).toMatchObject({ actor: { id: "bob" }, method: "token", expires_at: null });
  });

  it("answers 401 without credentials, and clears an unknown cookie", async () => {
    expect((await call(app, "/api/session")).status).toBe(401);
    const res = await call(app, "/api/session", { cookie: "scs_unknown" });
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/expired or was ended/);
    expect(cookieValue(res.setCookie)).toBe("");
    expect(res.setCookie).toMatch(/Max-Age=0/);
  });

  it("refuses a cookie-authenticated change without X-Scaffold-Request or from another origin", async () => {
    const session = await signIn(app, "alice", "alice-password");
    const create = (opts: object) => call(app, "/api/spaces", { method: "POST", body: { key: "WEB", name: "Web" }, cookie: session, ...opts });
    const missing = await create({ csrf: false });
    expect(missing.status).toBe(403);
    expect(missing.body.message).toMatch(/X-Scaffold-Request/);
    const crossSite = await create({ headers: { Origin: "https://evil.example" } });
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.message).toMatch(/evil\.example/);
    expect(await svc.db.selectFrom("spaces").selectAll().execute()).toEqual([]);

    // Reads need neither; a change with both goes through.
    expect((await call(app, "/api/spaces", { cookie: session, csrf: false })).status).toBe(200);
    expect((await create({ headers: { Origin: "http://scaffold.test" } })).status).toBe(201);
  });

  it("names SCAFFOLD_PUBLIC_URL when the Origin is a proxy's public address, and accepts it once set", async () => {
    // nginx's default proxy_pass: Host is the upstream, no X-Forwarded-Host.
    const body = { username: "alice", password: "alice-password" };
    const proxied = { url: "http://127.0.0.1:4317", headers: { Origin: "https://tracker.example", "X-Forwarded-Proto": "https" } };
    const refused = await call(app, "/api/session", { method: "POST", body, ...proxied });
    expect(refused.status).toBe(403);
    expect(refused.body.hint).toMatch(/SCAFFOLD_PUBLIC_URL=https:\/\/tracker\.example/);
    vi.stubEnv("SCAFFOLD_PUBLIC_URL", "https://tracker.example");
    try {
      expect((await call(app, "/api/session", { method: "POST", body, ...proxied })).status).toBe(200);
    } finally {
      vi.stubEnv("SCAFFOLD_PUBLIC_URL", undefined);
    }
  });

  it("doesn't ask bearer requests for the CSRF header", async () => {
    const tok = await svc.services.tokens.createToken({ actor: "bob" });
    expect((await call(app, "/api/spaces", { method: "POST", body: { key: "WEB", name: "Web" }, token: tok.token, csrf: false, headers: { Origin: "https://elsewhere.example" } })).status).toBe(201);
  });
});

describe("expiry and renewal", () => {
  it("ends a session 30 days after its last use and deletes it", async () => {
    const session = await signIn(app, "alice", "alice-password");
    const past = new Date(Date.now() - 1000).toISOString();
    await svc.db.updateTable("sessions").set({ expires_at: past, last_seen_at: new Date(Date.now() - 30 * DAY - 1000).toISOString() }).execute();
    const res = await call(app, "/api/session", { cookie: session });
    expect(res.status).toBe(401);
    expect(cookieValue(res.setCookie)).toBe("");
    expect(await sessionRow(session)).toBeUndefined();
  });

  it("slides the expiry forward when the session is used, and sends the cookie again", async () => {
    const session = await signIn(app, "alice", "alice-password");
    const twoDaysAgo = Date.now() - 2 * DAY;
    await svc.db
      .updateTable("sessions")
      .set({ last_seen_at: new Date(twoDaysAgo).toISOString(), expires_at: new Date(twoDaysAgo + 30 * DAY).toISOString() })
      .execute();
    const res = await call(app, "/api/session", { cookie: session });
    expect(res.status).toBe(200);
    expect(Date.parse(res.body.expires_at) - Date.now()).toBeGreaterThan(30 * DAY - 60_000);
    expect(cookieValue(res.setCookie)).toBe(session);
    expect(res.setCookie).toMatch(/HttpOnly/);
    const row = await sessionRow(session);
    expect(row!.expires_at.getTime()).toBe(Date.parse(res.body.expires_at));
    expect(Date.now() - row!.last_seen_at.getTime()).toBeLessThan(60_000);

    // Used again within a minute: nothing is written and the cookie isn't resent.
    const again = await call(app, "/api/session", { cookie: session });
    expect(again.setCookie).toBeNull();
    expect(again.body.expires_at).toBe(res.body.expires_at);
  });
});

describe("signing out", () => {
  it("ends the session, clears the cookie and logs it", async () => {
    const session = await signIn(app, "alice", "alice-password");
    const other = await signIn(app, "alice", "alice-password");
    const res = await call(app, "/api/session", { method: "DELETE", cookie: session });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ signed_out: true });
    expect(cookieValue(res.setCookie)).toBe("");
    expect((await call(app, "/api/session", { cookie: session })).status).toBe(401);
    // Only that browser is signed out.
    expect((await call(app, "/api/session", { cookie: other })).status).toBe(200);
    expect(await svc.db.selectFrom("activity").select("summary").where("action", "=", "signed_out").execute()).toEqual([{ summary: "Alice signed out" }]);
  });

  it("ends the cookie's session even when the request also carries a bearer token", async () => {
    const session = await signIn(app, "alice", "alice-password");
    const tok = await svc.services.tokens.createToken({ actor: "alice" });
    const res = await call(app, "/api/session", { method: "DELETE", cookie: session, token: tok.token, csrf: false });
    expect(res.body).toEqual({ signed_out: true });
    expect(cookieValue(res.setCookie)).toBe("");
    expect(await sessionRow(session)).toBeUndefined();
    expect((await call(app, "/api/session", { cookie: session })).status).toBe(401);
    expect((await call(app, "/api/session", { token: tok.token })).status).toBe(200);
  });

  it("needs the CSRF header like any other cookie-authenticated change", async () => {
    const session = await signIn(app, "alice", "alice-password");
    expect((await call(app, "/api/session", { method: "DELETE", cookie: session, csrf: false })).status).toBe(403);
    expect((await call(app, "/api/session", { cookie: session })).status).toBe(200);
  });
});

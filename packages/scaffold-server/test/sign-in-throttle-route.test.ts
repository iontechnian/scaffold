// PLAT-25: failed sign-ins are throttled per username and per client address. After 5 failures in
// a row for a username (20 for an address) each further failure locks it for twice as long, from 5 s
// up to 15 minutes; a locked attempt gets 429 with Retry-After and a hint, the same whether or not
// the username exists; a success clears the username's streak; the first lock is logged.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signInLockMs, signInThrottleKey } from "@scaffold/platform-core";
import { isLocal } from "../src/client-address.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import { call, tokenModeApp } from "./session-test-app.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-sign-in-throttle-"))));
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
});

afterEach(async () => {
  await svc.close();
  await drop();
});

// Tests call the app without a socket, so the address comes from X-Forwarded-For.
const attempt = (username: string, password: string, ip = "203.0.113.7") =>
  call(app, "/api/session", { method: "POST", body: { username, password }, headers: { "X-Forwarded-For": ip } });

async function fail(username: string, times: number, ip?: string) {
  for (let i = 0; i < times; i++) expect((await attempt(username, "wrong-password", ip)).status).toBe(401);
}

/** End every lock, as if its time had passed. */
const expireLocks = () => svc.db.updateTable("sign_in_failures").set({ locked_until: new Date(Date.now() - 1000) }).execute();

describe("the sign-in throttle", () => {
  it("locks a username after 5 failures, even for the right password, with 429, Retry-After and a hint", async () => {
    await fail("alice", 5);
    const res = await attempt("alice", "alice-password");
    expect(res.status).toBe(429);
    expect(res.setCookie).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(4);
    expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(5);
    expect(res.body).toMatchObject({ error: "RATE_LIMITED", details: { retry_after: Number(res.headers.get("retry-after")) } });
    expect(res.body.hint).toMatch(/Retry-After/);

    // Another address is locked out of alice too; another username from the same address isn't.
    expect((await attempt("alice", "alice-password", "198.51.100.1")).status).toBe(429);
    await svc.services.users.createUser({ id: "bob", password: "bob-password" });
    expect((await attempt("bob", "bob-password")).status).toBe(200);

    // Once the lock ends, the right password signs in.
    await expireLocks();
    expect((await attempt("alice", "alice-password")).status).toBe(200);
  });

  it("doubles the lock with each further failure", async () => {
    await fail("alice", 5);
    await expireLocks();
    await fail("alice", 1);
    const res = await attempt("alice", "alice-password");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(5);
    expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(10);
    expect(signInLockMs("user", 4)).toBe(0);
    expect([5, 6, 7].map((n) => signInLockMs("user", n))).toEqual([5_000, 10_000, 20_000]);
    expect(signInLockMs("user", 100)).toBe(15 * 60_000);
    expect(signInLockMs("ip", 19)).toBe(0);
    expect(signInLockMs("ip", 20)).toBe(5_000);
  });

  it("clears a username's streak on a successful sign-in", async () => {
    await fail("alice", 4);
    expect((await attempt("alice", "alice-password")).status).toBe(200);
    expect(await svc.db.selectFrom("sign_in_failures").selectAll().where("key", "=", signInThrottleKey("user", "alice")).execute()).toEqual([]);
    await fail("alice", 4);
    expect((await attempt("alice", "alice-password")).status).toBe(200);
  });

  it("answers a locked unknown username exactly like a locked user", async () => {
    await fail("alice", 5, "198.51.100.1");
    await fail("nobody", 5, "198.51.100.2");
    // Both locks end at the same moment, so the answers can be compared whole.
    await svc.db.updateTable("sign_in_failures").set({ locked_until: new Date(Date.now() + 60_000) }).where("locked_until", "is not", null).execute();
    const user = await attempt("alice", "alice-password", "198.51.100.3");
    const nobody = await attempt("nobody", "anything", "198.51.100.4");
    expect(nobody.status).toBe(429);
    expect(nobody.body).toEqual(user.body);
    expect(nobody.headers.get("retry-after")).toBe(user.headers.get("retry-after"));
  });

  it("locks an address after 20 failures, whichever usernames it tries", async () => {
    for (let i = 0; i < 20; i++) expect((await attempt(`guess-${i}`, "wrong-password")).status).toBe(401);
    expect((await attempt("alice", "alice-password")).status).toBe(429);
    expect((await attempt("alice", "alice-password", "198.51.100.9")).status).toBe(200);
  });

  it("logs each key's first lock without the password or an unknown username", async () => {
    await fail("alice", 5);
    await expireLocks();
    await fail("alice", 1); // extends the lock without another entry
    await fail("Hunter2-typed-as-name", 5, "198.51.100.5");
    const entries = await svc.db.selectFrom("activity").select(["actor_id", "action", "summary"]).where("action", "=", "sign_in_locked").orderBy("created_at").execute();
    expect(entries).toEqual([
      { actor_id: "elly", action: "sign_in_locked", summary: 'Sign-in as "Alice" locked for 5 s after 5 failed attempts in a row' },
      { actor_id: "elly", action: "sign_in_locked", summary: "Sign-in as an unknown username locked for 5 s after 5 failed attempts in a row" },
    ]);
    const stored = JSON.stringify([await svc.db.selectFrom("activity").selectAll().execute(), await svc.db.selectFrom("sign_in_failures").selectAll().execute()]);
    expect(stored).not.toContain("wrong-password");
    expect(stored.toLowerCase()).not.toContain("hunter2");
    expect(stored).not.toContain("203.0.113.7");
  });

  it("logs an address's lock with the address", async () => {
    for (let i = 0; i < 20; i++) await attempt(`guess-${i}`, "wrong-password");
    const entries = await svc.db.selectFrom("activity").select("summary").where("action", "=", "sign_in_locked").execute();
    expect(entries).toEqual([{ summary: "Sign-in from 203.0.113.7 locked for 5 s after 20 failed attempts in a row" }]);
  });

  it("tells local proxy addresses from public ones", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.17.0.1", "192.168.1.1", "::1", "fd00::1", "fe80::1"]) expect(isLocal(a)).toBe(true);
    for (const a of ["203.0.113.7", "172.32.0.1", "8.8.8.8", "2001:db8::1"]) expect(isLocal(a)).toBe(false);
  });
});

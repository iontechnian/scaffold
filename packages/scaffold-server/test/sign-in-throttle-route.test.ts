// PLAT-25: failed sign-ins are throttled per username and per client address. After 5 attempts in
// a row that didn't succeed for a username (20 for an address) each further one locks it for twice
// as long, from 5 s up to 15 minutes; attempts are counted before the password is checked, so
// parallel guesses don't get past the threshold; a locked attempt gets 429 with Retry-After and a
// hint, the same whether or not the username exists; a success clears the username's streak (and
// the address's below its threshold); the first lock is logged. The address is the peer's, or
// X-Forwarded-For's from a peer in SCAFFOLD_TRUSTED_PROXIES; a local peer that isn't one counts no
// address at all.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signInLockMs, signInThrottleKey } from "@scaffold/platform-core";
import { isLocal, normalizeAddress, trustedProxies } from "../src/client-address.js";
import { openServer, type ServerScaffold } from "../src/modules.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import { call, tokenModeApp } from "./session-test-app.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-sign-in-throttle-"))));
});
beforeEach(() => {
  vi.stubEnv("SCAFFOLD_TRUSTED_PROXIES", PROXY);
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

/** A reverse proxy in front of the server, named in SCAFFOLD_TRUSTED_PROXIES. */
const PROXY = "10.0.0.2";

// Through the trusted proxy, so the address is X-Forwarded-For's.
const attempt = (username: string, password: string, ip = "203.0.113.7") =>
  call(app, "/api/session", { method: "POST", body: { username, password }, headers: { "X-Forwarded-For": ip }, peer: PROXY });

/** An attempt straight from a peer, with an optional (untrusted unless the peer is PROXY) X-Forwarded-For. */
const direct = (username: string, password: string, peer: string, forwarded?: string) =>
  call(app, "/api/session", { method: "POST", body: { username, password }, headers: forwarded ? { "X-Forwarded-For": forwarded } : {}, peer });

async function fail(username: string, times: number, ip?: string) {
  for (let i = 0; i < times; i++) expect((await attempt(username, "wrong-password", ip)).status).toBe(401);
}

/** End every lock, as if its time had passed. */
const expireLocks = () => svc.db.updateTable("sign_in_attempts").set({ locked_until: new Date(Date.now() - 1000) }).execute();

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
    expect(await svc.db.selectFrom("sign_in_attempts").selectAll().where("key", "=", signInThrottleKey("user", "alice")).execute()).toEqual([]);
    await fail("alice", 4);
    expect((await attempt("alice", "alice-password")).status).toBe(200);
  });

  it("answers a locked unknown username exactly like a locked user", async () => {
    await fail("alice", 5, "198.51.100.1");
    await fail("nobody", 5, "198.51.100.2");
    // Both locks end at the same moment, so the answers can be compared whole.
    await svc.db.updateTable("sign_in_attempts").set({ locked_until: new Date(Date.now() + 60_000) }).where("locked_until", "is not", null).execute();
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
    const stored = JSON.stringify([await svc.db.selectFrom("activity").selectAll().execute(), await svc.db.selectFrom("sign_in_attempts").selectAll().execute()]);
    expect(stored).not.toContain("wrong-password");
    expect(stored.toLowerCase()).not.toContain("hunter2");
    expect(stored).not.toContain("203.0.113.7");
  });

  it("logs an address's lock with the address", async () => {
    for (let i = 0; i < 20; i++) await attempt(`guess-${i}`, "wrong-password");
    const entries = await svc.db.selectFrom("activity").select("summary").where("action", "=", "sign_in_locked").execute();
    expect(entries).toEqual([{ summary: "Sign-in from 203.0.113.7 locked for 5 s after 20 failed attempts in a row" }]);
  });

  it("lets at most 5 of a burst of parallel guesses at one username be checked", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => attempt("alice", `wrong-${i}`, `198.51.100.${i + 1}`)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
  });

  it("lets at most 20 of a burst of parallel guesses from one address be checked", async () => {
    const results = await Promise.all(Array.from({ length: 26 }, (_, i) => attempt(`guess-${i}`, "wrong-password")));
    expect(results.filter((r) => r.status === 401)).toHaveLength(20);
    expect(results.filter((r) => r.status === 429)).toHaveLength(6);
  });

  it("clears an address's streak on a success while it is below 20, but not once it is locked", async () => {
    for (let i = 0; i < 19; i++) await attempt(`guess-${i}`, "wrong-password");
    expect((await attempt("alice", "alice-password")).status).toBe(200);
    for (let i = 0; i < 19; i++) expect((await attempt(`more-${i}`, "wrong-password")).status).toBe(401);
    expect((await attempt("alice", "alice-password")).status).toBe(200);

    for (let i = 0; i < 20; i++) await attempt(`last-${i}`, "wrong-password");
    await svc.services.users.createUser({ id: "bob", password: "bob-password" });
    await expireLocks();
    expect((await attempt("bob", "bob-password")).status).toBe(200);
    // bob's success didn't reset the locked streak: his attempt, the 21st, locked the address again.
    const row = await svc.db.selectFrom("sign_in_attempts").select("attempts").where("key", "=", signInThrottleKey("ip", "203.0.113.7")).executeTakeFirst();
    expect(row?.attempts).toBe(21);
    expect((await attempt("alice", "alice-password")).status).toBe(429);
  });

  it("counts no address for a local peer that isn't a trusted proxy, ignoring its X-Forwarded-For", async () => {
    // Docker's port forwarding: every client's peer is the gateway. 25 typos across usernames
    // don't lock anyone else out, and a forged header neither counts nor dodges anything.
    for (let i = 0; i < 25; i++) expect((await direct(`guess-${i}`, "wrong-password", "172.17.0.1", `192.0.2.${i}`)).status).toBe(401);
    expect((await direct("alice", "alice-password", "172.17.0.1")).status).toBe(200);
    expect(await svc.db.selectFrom("sign_in_attempts").select("key").where("key", "=", signInThrottleKey("ip", "172.17.0.1")).execute()).toEqual([]);
    expect(await svc.db.selectFrom("sign_in_attempts").select("key").where("key", "=", signInThrottleKey("ip", "192.0.2.3")).execute()).toEqual([]);
    // The username limit still holds.
    await fail("bob", 5);
    expect((await direct("bob", "anything", "172.17.0.1")).status).toBe(429);
  });

  it("keys a public peer on its own address, whatever X-Forwarded-For it sends", async () => {
    for (let i = 0; i < 20; i++) expect((await direct(`guess-${i}`, "wrong-password", "203.0.113.50", `192.0.2.${i}`)).status).toBe(401);
    expect((await direct("alice", "alice-password", "203.0.113.50", "192.0.2.200")).status).toBe(429);
    expect((await direct("alice", "alice-password", "203.0.113.51")).status).toBe(200);
  });

  it("doesn't count a trusted proxy's own address when it forwards none", async () => {
    for (let i = 0; i < 25; i++) expect((await direct(`guess-${i}`, "wrong-password", PROXY)).status).toBe(401);
    expect((await direct("alice", "alice-password", PROXY)).status).toBe(200);
  });

  it("reads forwarded addresses with ports and brackets, and refuses an invalid trusted proxy", () => {
    expect(normalizeAddress("203.0.113.7:5123")).toBe("203.0.113.7");
    expect(normalizeAddress("[2001:DB8::1]:443")).toBe("2001:db8::1");
    expect(normalizeAddress("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeAddress("unknown")).toBeNull();
    vi.stubEnv("SCAFFOLD_TRUSTED_PROXIES", "10.0.0.0/8, fd00::1");
    expect(trustedProxies().check("10.9.8.7", "ipv4")).toBe(true);
    expect(trustedProxies().check("fd00::1", "ipv6")).toBe(true);
    vi.stubEnv("SCAFFOLD_TRUSTED_PROXIES", "10.0.0.0/33");
    expect(() => trustedProxies()).toThrow(/SCAFFOLD_TRUSTED_PROXIES has an invalid entry "10.0.0.0\/33"/);
  });

  it("tells local proxy addresses from public ones", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.17.0.1", "192.168.1.1", "::1", "fd00::1", "fe80::1"]) expect(isLocal(a)).toBe(true);
    for (const a of ["203.0.113.7", "172.32.0.1", "8.8.8.8", "2001:db8::1"]) expect(isLocal(a)).toBe(false);
  });
});

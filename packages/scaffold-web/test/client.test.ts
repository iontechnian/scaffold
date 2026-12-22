// PLAT-17: the web client signs in with the session cookie, sends X-Scaffold-Request on every call,
// never a token, and drops a token an older version stored without reading it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthRequired, forgetStoredToken, RateLimited, req } from "../src/api/client";

let store: Map<string, string>;
let reads: number;
beforeEach(() => {
  store = new Map();
  reads = 0;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (reads++, store.get(k) ?? null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) => new Response(JSON.stringify(body), { status, headers }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("forgetStoredToken", () => {
  it("removes the token under both keys without reading it", () => {
    store.set("scaffold.token", "scf_new");
    store.set("scaffold-tasker.token", "scf_old");
    store.set("scaffold.collapsed-spaces", "[]");
    forgetStoredToken();
    expect([...store.keys()]).toEqual(["scaffold.collapsed-spaces"]);
    expect(reads).toBe(0);
  });

  it("does nothing when storage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => forgetStoredToken()).not.toThrow();
  });
});

describe("req", () => {
  it("sends the cookie and X-Scaffold-Request, and no token even when one is still stored", async () => {
    store.set("scaffold.token", "scf_left_behind");
    const fetch = stubFetch(200, { ok: true });
    await expect(req("POST", "/api/things", { a: 1 })).resolves.toEqual({ ok: true });
    const [path, init] = fetch.mock.calls[0]!;
    expect(path).toBe("/api/things");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ "x-scaffold-request": "1", "content-type": "application/json" });
    expect(init.body).toBe('{"a":1}');
    expect(reads).toBe(0);
  });

  it("sends X-Scaffold-Request on reads too", async () => {
    const fetch = stubFetch(200, []);
    await req("GET", "/api/users");
    expect(fetch.mock.calls[0]![1].headers).toEqual({ "x-scaffold-request": "1" });
  });

  it("throws AuthRequired on 401", async () => {
    stubFetch(401, { error: "UNAUTHORIZED", message: "Wrong username or password.", hint: "Check both." });
    const err = await req("POST", "/api/session", {}).catch((e) => e);
    expect(err).toBeInstanceOf(AuthRequired);
    expect(err.message).toBe("Wrong username or password.");
    expect(err.hint).toBe("Check both.");
  });

  it("throws RateLimited with the Retry-After wait on 429", async () => {
    stubFetch(429, { error: "RATE_LIMITED", message: "Too many failed sign-ins.", hint: "Wait 10 seconds." }, { "Retry-After": "10" });
    const err = await req("POST", "/api/session", {}).catch((e) => e);
    expect(err).toBeInstanceOf(RateLimited);
    expect(err.retryAfter).toBe(10);
    expect(err.code).toBe("RATE_LIMITED");
  });
});

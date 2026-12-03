// DOCS-11 review: the stored token moves from the key used before the rename to `scaffold.token`.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { session } from "../src/api/client";

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe("session", () => {
  it("moves a token stored under the old key to the new one and deletes the old copy", () => {
    store.set("scaffold-tasker.token", "scf_old");
    expect(session.get()).toBe("scf_old");
    expect([...store]).toEqual([["scaffold.token", "scf_old"]]);
    expect(session.get()).toBe("scf_old");
  });

  it("keeps the new key's token when both are set, and still deletes the old one", () => {
    store.set("scaffold-tasker.token", "scf_old");
    store.set("scaffold.token", "scf_new");
    expect(session.get()).toBe("scf_new");
    expect([...store]).toEqual([["scaffold.token", "scf_new"]]);
  });

  it("stores and clears under the new key", () => {
    expect(session.get()).toBeNull();
    session.set("scf_x");
    expect(store.get("scaffold.token")).toBe("scf_x");
    session.set(null);
    expect(store.size).toBe(0);
  });

  it("reads nothing when storage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(session.get()).toBeNull();
  });
});

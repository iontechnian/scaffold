// PLAT-16 (decisions.md D87 (2)): passwords are hashed with node:crypto's scrypt, each hash with its
// own salt and parameters, and compared in constant time.
import { describe, expect, it } from "vitest";
import { checkPassword, DEFAULT_SCRYPT, hashPassword, verifyPassword } from "../src/index.js";

describe("password hashes", () => {
  it("verifies the password it was made from and nothing else", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored).toMatchObject(DEFAULT_SCRYPT);
    expect(stored.hash).toHaveLength(64);
    expect(await verifyPassword("correct horse battery", stored)).toBe(true);
    expect(await verifyPassword("correct horse batterY", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("salts every hash, and verifies with the parameters stored beside it", async () => {
    const a = await hashPassword("same password");
    const b = await hashPassword("same password");
    expect(a.salt.equals(b.salt)).toBe(false);
    expect(a.hash.equals(b.hash)).toBe(false);
    const cheap = await hashPassword("old password", { cost: 2 ** 10, blockSize: 8, parallelization: 1 });
    expect(await verifyPassword("old password", cheap)).toBe(true);
  });

  it("refuses passwords outside the length limits", () => {
    expect(() => checkPassword("short")).toThrow(/8 to 1024 characters/);
    expect(() => checkPassword("x".repeat(1025))).toThrow(/8 to 1024 characters/);
    expect(() => checkPassword("long enough")).not.toThrow();
  });
});

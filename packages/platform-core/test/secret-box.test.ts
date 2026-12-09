// GH-3 (decisions.md D63): SecretBox seals secrets under SCAFFOLD_SECRET_KEY with AES-256-GCM.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SecretBox } from "../src/shared/secret-box.js";

const keyB64 = randomBytes(32).toString("base64");
const PURPOSE = "github_connection.token";

describe("SecretBox", () => {
  it("round-trips, with a fresh IV every seal and the stored format v1.<iv>.<tag>.<ciphertext>", () => {
    const box = SecretBox.fromKey(keyB64);
    const a = box.seal("ghp_secret123", PURPOSE);
    const b = box.seal("ghp_secret123", PURPOSE);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/);
    expect(a).not.toContain("ghp_secret123");
    expect(box.open(a, PURPOSE)).toBe("ghp_secret123");
    expect(box.open(box.seal("", PURPOSE), PURPOSE)).toBe("");
  });

  it("refuses an altered value, another purpose and another key, without quoting the value", () => {
    const box = SecretBox.fromKey(keyB64);
    const sealed = box.seal("ghp_secret123", PURPOSE);
    const [v, iv, tag, ct] = sealed.split(".") as [string, string, string, string];
    const flipped = ct.slice(0, -2) + (ct.at(-2) === "A" ? "B" : "A") + ct.at(-1);
    const fail = { code: "VALIDATION", message: expect.stringContaining("couldn't be decrypted") };
    expect(() => box.open([v, iv, tag, flipped].join("."), PURPOSE)).toThrow(expect.objectContaining(fail));
    expect(() => box.open(sealed, "other.purpose")).toThrow(expect.objectContaining(fail));
    expect(() => box.open("plain-text", PURPOSE, "Reconnect.")).toThrow(expect.objectContaining({ ...fail, hint: "Reconnect." }));
    expect(() => box.open(`v2.${iv}.${tag}.${ct}`, PURPOSE)).toThrow(expect.objectContaining(fail));
    const other = SecretBox.fromKey(randomBytes(32).toString("base64"));
    expect(other.keyId).not.toBe(box.keyId);
    const err = (() => {
      try {
        other.open(sealed, PURPOSE);
      } catch (e) {
        return e as Error;
      }
    })();
    expect(err?.message).not.toContain(ct);
  });

  it("takes a key as base64, base64url or hex, with a key_id from its SHA-256", () => {
    const raw = randomBytes(32);
    const ids = [raw.toString("base64"), raw.toString("base64url"), raw.toString("hex"), raw.toString("hex").toUpperCase(), ` ${raw.toString("base64")}\n`].map((k) => SecretBox.fromKey(k).keyId);
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).toMatch(/^[0-9a-f]{8}$/);
    // The same key opens what another box built from it sealed.
    const sealed = SecretBox.fromKey(raw.toString("hex")).seal("x", PURPOSE);
    expect(SecretBox.fromKey(raw.toString("base64")).open(sealed, PURPOSE)).toBe("x");
  });

  it("refuses a key that isn't 32 bytes, naming the variable and how to make one, never the value", () => {
    for (const bad of ["short", randomBytes(16).toString("base64"), randomBytes(33).toString("hex"), "a".repeat(63), `${keyB64.slice(0, -4)}!!!!`, "correct horse battery staple"]) {
      expect(() => SecretBox.fromKey(bad, "SCAFFOLD_SECRET_KEY")).toThrow(
        expect.objectContaining({ code: "VALIDATION", message: expect.stringContaining("SCAFFOLD_SECRET_KEY"), hint: expect.stringContaining("openssl rand -base64 32") }),
      );
      try {
        SecretBox.fromKey(bad);
      } catch (e) {
        expect((e as Error).message).not.toContain(bad);
      }
    }
  });

  it("reads SCAFFOLD_SECRET_KEY, null when unset or empty", () => {
    expect(SecretBox.fromEnv({})).toBeNull();
    expect(SecretBox.fromEnv({ SCAFFOLD_SECRET_KEY: " " })).toBeNull();
    expect(SecretBox.fromEnv({ SCAFFOLD_SECRET_KEY: keyB64 })?.keyId).toBe(SecretBox.fromKey(keyB64).keyId);
    expect(() => SecretBox.fromEnv({ SCAFFOLD_SECRET_KEY: "nope" })).toThrow(/SCAFFOLD_SECRET_KEY is not a valid key/);
    expect(SecretBox.missingKey("Connecting GitHub", {})).toMatchObject({ code: "VALIDATION", message: expect.stringContaining("SCAFFOLD_SECRET_KEY"), hint: expect.stringContaining("openssl rand") });
  });
});

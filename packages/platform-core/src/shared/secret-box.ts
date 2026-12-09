import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { envName, readEnv } from "./env.js";
import { ScaffoldError } from "./errors.js";

/** The variable `readEnv` reads the key from: `SCAFFOLD_SECRET_KEY`. */
export const SECRET_KEY_ENV = "SECRET_KEY";
/** The stored format's version prefix. */
const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const GENERATE = "Generate one with `openssl rand -base64 32` (32 random bytes as base64, or 64 hex characters)";

/**
 * Seals small secrets (a GitHub token, later a webhook secret) for storage in the database
 * (docs/suite/github.md §3, decisions.md D63): AES-256-GCM with a random 96-bit IV per seal and the
 * purpose (e.g. `"github_connection.token"`) as additional authenticated data, so a sealed value
 * copied into another column doesn't open there. The stored text is `v1.<iv>.<tag>.<ciphertext>`,
 * each part base64url.
 *
 * `keyId` (the first 8 hex characters of the key's SHA-256) is stored beside a sealed value, so a
 * caller can tell "sealed under another key" from a damaged value before trying to open it.
 * Nothing here ever puts a plaintext or the key into an error message.
 */
export class SecretBox {
  readonly keyId: string;

  private constructor(private readonly key: Buffer) {
    this.keyId = createHash("sha256").update(key).digest("hex").slice(0, 8);
  }

  /**
   * A box for a key given as 32 bytes in base64 (standard or url-safe, padding optional) or as 64
   * hex characters. Anything else is a VALIDATION error naming `source` (the variable it came from)
   * and how to generate a key; the value itself is never quoted.
   */
  static fromKey(raw: string, source = envName(SECRET_KEY_ENV)): SecretBox {
    const key = parseKey(raw.trim());
    if (!key) {
      throw new ScaffoldError("VALIDATION", `${source} is not a valid key: it must be 32 bytes, as base64 or as 64 hex characters.`, `${GENERATE}, set it as ${source} and restart.`);
    }
    return new SecretBox(key);
  }

  /**
   * The box for `SCAFFOLD_SECRET_KEY` (`readEnv`), or null when it isn't set (or is empty): an
   * install that never stores a secret needs no key. A malformed key throws, as `fromKey`.
   */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): SecretBox | null {
    const raw = readEnv(SECRET_KEY_ENV, env);
    if (raw === undefined || raw.trim() === "") return null;
    return SecretBox.fromKey(raw, envName(SECRET_KEY_ENV, env));
  }

  /** The error for a missing key, for callers that need one to store a secret. */
  static missingKey(what: string, env: NodeJS.ProcessEnv = process.env): ScaffoldError {
    const name = envName(SECRET_KEY_ENV, env);
    return new ScaffoldError("VALIDATION", `${what} needs ${name}, the key secrets are encrypted with, and it isn't set.`, `${GENERATE}, set it as ${name} where the server runs (and for scaffold-admin), and restart. Keep it: secrets stored under it can't be read without it.`);
  }

  /** Seals `plaintext` for `purpose`. Every call uses a fresh IV, so sealing the same text twice gives different results. */
  seal(plaintext: string, purpose: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(purpose, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), ciphertext].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
  }

  /**
   * Opens a value `seal` made for the same `purpose`. A value sealed under another key, for another
   * purpose, altered or not in the stored format is a VALIDATION error with `hint` (what the caller
   * should do, e.g. reconnect); the error never carries any part of the value.
   */
  open(sealed: string, purpose: string, hint = "Store the secret again."): string {
    const fail = () => new ScaffoldError("VALIDATION", "A stored secret couldn't be decrypted: it was sealed under another key or for another use, or it was altered.", hint);
    const parts = sealed.split(".");
    if (parts.length !== 4 || parts[0] !== VERSION) throw fail();
    const [iv, tag, ciphertext] = parts.slice(1).map((p) => Buffer.from(p, "base64url")) as [Buffer, Buffer, Buffer];
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw fail();
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(purpose, "utf8"));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    } catch {
      throw fail();
    }
  }
}

/** 64 hex characters, or base64/base64url that decodes to exactly 32 bytes and round-trips (so stray characters aren't skipped). */
function parseKey(raw: string): Buffer | null {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) return null;
  const urlSafe = raw.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const key = Buffer.from(urlSafe, "base64url");
  if (key.length !== KEY_BYTES || key.toString("base64url") !== urlSafe) return null;
  return key;
}

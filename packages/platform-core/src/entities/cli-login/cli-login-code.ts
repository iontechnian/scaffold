import { randomBytes, randomInt } from "node:crypto";
import { hashToken } from "../token/token-hash.js";

/** How long a `scaffold login` waits for a person to approve it (decisions.md D97 (2)). */
export const CLI_LOGIN_TTL_MS = 10 * 60 * 1000;

/** How often the CLI asks whether it was approved, in seconds. */
export const CLI_LOGIN_POLL_SECONDS = 2;

/**
 * Requests waiting at once, so the unauthenticated start can't fill the table or lock everyone out
 * (decisions.md D97 (3)): per client address; for all requests whose address is unknown together
 * (a private or loopback peer that isn't a trusted proxy, e.g. Docker's port forwarding), so they
 * can't use up the pool for known addresses; and in all.
 */
export const CLI_LOGIN_MAX_PENDING = { address: 5, unknownAddress: 10, total: 100 } as const;

/** The transaction-level advisory lock `start` holds while it counts and inserts, so the caps hold under concurrency. */
export const CLI_LOGIN_START_LOCK = 0x5c11_0601;

/** The CLI's secret for its request: 32 random bytes. Only its hash is stored (`hashDeviceCode`). */
export function newDeviceCode(): string {
  return `scd_${randomBytes(32).toString("base64url")}`;
}

export function hashDeviceCode(code: string): string {
  return hashToken(code);
}

/** Consonants only (RFC 8628 §6.1): no vowels, so no words, and nothing that reads like a digit. */
const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";

/** The code the person compares in the terminal and the browser, e.g. `BDFG-HJKL`. */
export function newUserCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** A user code as typed or pasted (any case, spaces or dashes) in its stored form, or null when it can't be one. */
export function normalizeUserCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s-]/g, "");
  if (s.length !== 8 || [...s].some((c) => !USER_CODE_ALPHABET.includes(c))) return null;
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

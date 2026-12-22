import { randomBytes } from "node:crypto";
import { hashToken } from "../token/token-hash.js";

/** How long a session lasts after its last use (decisions.md D87 (2)). */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** A session's expiry and last use are written at most this often, so polling doesn't write on every request. */
export const SESSION_RENEW_AFTER_MS = 60_000;

/** A new session id for the cookie: 32 random bytes. Only its hash is stored (`hashSessionId`). */
export function newSessionId(): string {
  return `scs_${randomBytes(32).toString("base64url")}`;
}

/** The stored form of a session id: its sha256, like an access token's. */
export function hashSessionId(id: string): string {
  return hashToken(id);
}

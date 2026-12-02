import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** A new one-time secret for an upload URL: 32 random bytes, URL-safe. Shown once, never stored. */
export const newUploadSecret = () => randomBytes(32).toString("base64url");

/** What is stored instead of the secret: its sha256 in hex, like API tokens. */
export const hashUploadSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** Whether `secret` matches the stored hash, compared in constant time. */
export function uploadSecretMatches(secret: string, storedHash: string): boolean {
  const given = Buffer.from(hashUploadSecret(secret), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return given.length === stored.length && timingSafeEqual(given, stored);
}

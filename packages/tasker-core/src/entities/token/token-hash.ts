import { createHash } from "node:crypto";

/** Tokens are stored as sha256 hashes; the secret itself is shown once and never stored. */
export function hashToken(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

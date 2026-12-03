import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ScaffoldError } from "@scaffold/platform-core";

/** The key file's name in the data dir. */
export const CONTENT_URL_KEY_FILE = "content-url.key";

/**
 * The key content URLs are signed with (decisions.md D41): generated once and stored in Docs' data
 * dir (`<data dir>/content-url.key`, 32 random bytes as hex, readable only by the server's user), so
 * it survives restarts and every server process sharing the data dir signs alike. Without a data dir
 * (an in-memory database) the key is random per process, like the files themselves. Read once at
 * startup; the key never leaves the server.
 */
export function loadContentUrlKey(dataDir: string | null): Uint8Array {
  if (dataDir === null) return randomBytes(32);
  const path = join(dataDir, CONTENT_URL_KEY_FILE);
  mkdirSync(dataDir, { recursive: true });
  try {
    // `wx`: only the first process creates it; one that loses the race reads the winner's key below.
    writeFileSync(path, `${randomBytes(32).toString("hex")}\n`, { flag: "wx", mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
  const hex = readFileSync(path, "utf8").trim();
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new ScaffoldError(
      "VALIDATION",
      `${path} doesn't hold a content URL key (64 hex characters).`,
      "Delete the file and restart the server; a new key is generated (content links handed out before stop working, and pages give new ones when read again).",
    );
  }
  return Buffer.from(hex, "hex");
}

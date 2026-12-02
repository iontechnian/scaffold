import { invalid } from "@scaffold/platform-core";
import type { ByteRange } from "./blob-store.js";

const SHA256 = /^[0-9a-f]{64}$/;

/** Refuses anything but a sha256 in lowercase hex: hashes become file paths in `FsBlobStore`. */
export function checkSha256(sha256: string): void {
  if (typeof sha256 !== "string" || !SHA256.test(sha256)) {
    throw invalid(`"${String(sha256).slice(0, 80)}" is not a sha256 hash.`, "Pass the content's sha256 as 64 lowercase hex characters.");
  }
}

/** The error for content whose hash isn't the one it was stored under. */
export function hashMismatch(expected: string, actual: string) {
  return invalid(
    `The content's sha256 is ${actual}, not ${expected}; nothing was stored.`,
    "Hash the exact bytes you send (e.g. `sha256sum <file>`) and send them again unchanged.",
    { expected, actual },
  );
}

/** Checks a range and returns its first byte and the byte after its last, clamped to `size`. */
export function rangeBounds(range: ByteRange | undefined, size: number): { start: number; endExclusive: number } {
  if (!range) return { start: 0, endExclusive: size };
  const { start, end } = range;
  const ok = Number.isSafeInteger(start) && start >= 0 && (end === undefined || (Number.isSafeInteger(end) && end >= start));
  if (!ok) {
    throw invalid(
      `Invalid byte range ${JSON.stringify(range)}.`,
      "Pass { start, end? } with whole numbers, 0 <= start <= end; end is the last byte, inclusive.",
    );
  }
  const endExclusive = Math.min(size, end === undefined ? size : end + 1);
  return { start: Math.min(start, size), endExclusive: Math.max(Math.min(start, size), endExclusive) };
}

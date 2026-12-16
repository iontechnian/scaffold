import { ScaffoldError, SecretBox } from "@scaffold/platform-core";

/** The secret key as the connection sees it: a box, or why there is none (unset, or not a valid key). */
export type SecretKeyState = { box: SecretBox } | { box: null; error: ScaffoldError | null };

/**
 * Reads `SCAFFOLD_SECRET_KEY` now (`SecretBox.fromEnv`), so a key set or changed takes effect for
 * the next call. A malformed key is reported, not thrown, so reading the status still works.
 */
export function readSecretKey(read: () => SecretBox | null = () => SecretBox.fromEnv()): SecretKeyState {
  try {
    const box = read();
    return box ? { box } : { box: null, error: null };
  } catch (err) {
    if (err instanceof ScaffoldError) return { box: null, error: err };
    throw err;
  }
}

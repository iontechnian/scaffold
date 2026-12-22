import { createHash } from "node:crypto";

/**
 * The sign-in throttle's policy (PLAT-25). Sign-in attempts are counted per username (whether or not
 * it exists, so the throttle doesn't tell which do) and per client address, each one before its
 * password is checked, so a burst of parallel guesses can't all get past the threshold. Once a
 * username has had 5 attempts in a row that didn't succeed, or an address 20 (people behind one NAT
 * share it), each further one locks that key for twice as long as the last: 5 s, 10 s, 20 s, ... up
 * to 15 minutes, starting as the attempt is claimed. While a key is locked every attempt with it
 * gets 429, the right password included. A success clears the username's streak, and the address's
 * only while it is below its threshold (so people sharing an address don't add up their typos
 * forever, but one valid account can't reset an address already locked for guessing at others); a
 * streak with no attempt for a day is forgotten.
 */
export type SignInThrottleKind = "user" | "ip";

export const SIGN_IN_FREE_ATTEMPTS: Record<SignInThrottleKind, number> = { user: 5, ip: 20 };
export const SIGN_IN_LOCK_BASE_MS = 5_000;
export const SIGN_IN_LOCK_MAX_MS = 15 * 60_000;
export const SIGN_IN_FORGET_AFTER_MS = 24 * 60 * 60_000;

/** How long a key is locked by its `attempts`th attempt in a row (0 below the threshold). */
export function signInLockMs(kind: SignInThrottleKind, attempts: number): number {
  const over = attempts - SIGN_IN_FREE_ATTEMPTS[kind];
  if (over < 0) return 0;
  return Math.min(SIGN_IN_LOCK_BASE_MS * 2 ** Math.min(over, 30), SIGN_IN_LOCK_MAX_MS);
}

/** The stored key for a username or an address: a hash, so what was typed as a username is never stored. */
export function signInThrottleKey(kind: SignInThrottleKind, value: string): string {
  return createHash("sha256").update(`${kind}:${value}`).digest("hex");
}

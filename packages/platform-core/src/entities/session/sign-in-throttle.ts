import { createHash } from "node:crypto";

/**
 * The sign-in throttle's policy (PLAT-25). Failed sign-ins are counted per username (whether or not
 * it exists, so the throttle doesn't tell which do) and per client address. Once a username has
 * failed 5 times in a row, or an address 20 times (people behind one NAT or proxy share it), each
 * further failure locks that key for twice as long as the last: 5 s, 10 s, 20 s, ... up to 15
 * minutes. While a key is locked every attempt with it gets 429, the right password included. A
 * success clears the username's streak (not the address's, so one valid account can't reset an
 * address that is guessing at others); a streak with no failure for a day is forgotten.
 */
export type SignInThrottleKind = "user" | "ip";

export const SIGN_IN_FREE_FAILURES: Record<SignInThrottleKind, number> = { user: 5, ip: 20 };
export const SIGN_IN_LOCK_BASE_MS = 5_000;
export const SIGN_IN_LOCK_MAX_MS = 15 * 60_000;
export const SIGN_IN_FORGET_AFTER_MS = 24 * 60 * 60_000;

/** How long a key is locked after its `failures`th failure in a row (0 below the threshold). */
export function signInLockMs(kind: SignInThrottleKind, failures: number): number {
  const over = failures - SIGN_IN_FREE_FAILURES[kind];
  if (over < 0) return 0;
  return Math.min(SIGN_IN_LOCK_BASE_MS * 2 ** Math.min(over, 30), SIGN_IN_LOCK_MAX_MS);
}

/** The stored key for a username or an address: a hash, so what was typed as a username is never stored. */
export function signInThrottleKey(kind: SignInThrottleKind, value: string): string {
  return createHash("sha256").update(`${kind}:${value}`).digest("hex");
}

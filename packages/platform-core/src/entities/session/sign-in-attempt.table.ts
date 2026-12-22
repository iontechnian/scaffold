import type { Timestamptz } from "../user/user.table.js";

/** A throttled sign-in key's streak (PLAT-25, `sign-in-throttle.ts`). */
export interface SignInAttemptsTable {
  /** sha256 of `user:<username>` or `ip:<address>` (`signInThrottleKey`). */
  key: string;
  /** Attempts in the streak, counted before each password check; a success clears or rolls it back. */
  attempts: number;
  last_attempt_at: Timestamptz;
  /** Until when attempts with this key are refused (429); null before the streak reaches its threshold. */
  locked_until: Timestamptz | null;
}

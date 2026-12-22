import type { Timestamptz } from "../user/user.table.js";

/** A throttled sign-in key's streak of failures (PLAT-25, `sign-in-throttle.ts`). */
export interface SignInFailuresTable {
  /** sha256 of `user:<username>` or `ip:<address>` (`signInThrottleKey`). */
  key: string;
  failures: number;
  last_failure_at: Timestamptz;
  /** Until when attempts with this key are refused (429); null before the streak reaches its threshold. */
  locked_until: Timestamptz | null;
}

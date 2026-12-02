/** SQLITE_BUSY and its extended codes (SQLITE_BUSY_RECOVERY, SQLITE_BUSY_SNAPSHOT, ...). */
export function isSqliteBusy(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("SQLITE_BUSY");
}

/**
 * Runs `attempt` until it stops failing with SQLITE_BUSY or `waitMs` has passed, polling every
 * `retryMs` without blocking the event loop (better-sqlite3's own busy wait is synchronous).
 */
export async function retryWhileBusy<T>(attempt: () => T | Promise<T>, waitMs: number, retryMs = 20): Promise<T> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      return await attempt();
    } catch (err) {
      if (!isSqliteBusy(err) || Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
  }
}
